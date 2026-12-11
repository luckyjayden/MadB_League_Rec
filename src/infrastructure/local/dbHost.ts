/**
 * 로컬 DB 호스트(워커 안에서 실행). 탭들의 요청을 받아 PGlite 하나에서 직렬로 처리한다.
 * 요청 하나 = 트랜잭션 하나(역할·JWT sub를 set local) — PostgREST와 같은 방식.
 * 쓰기 RPC는 IndexedDB 반영(syncToFs)까지 끝낸 뒤 응답한다(새로고침해도 유실 없음).
 */
import { PGlite, types } from '@electric-sql/pglite'
import { localAdminPasswordLogin } from './adminLogin'
import { callRpc, withActor, type Queryable } from './pgliteDb'
import { LOCAL_DB_PREFIX, buildFresh, isReady } from './prepare'

export type HostRequest =
  | { id: number; op: 'init'; name: string }
  | {
      id: number
      op: 'rpc'
      fn: string
      args: Record<string, unknown>
      userId: string | null
      write: boolean
    }
  | { id: number; op: 'select'; sql: string; params: unknown[]; userId: string | null }
  | { id: number; op: 'admin_query'; sql: string; params: unknown[] }
  | { id: number; op: 'admin_password_login'; password: string }

export type HostResponse =
  { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string }

interface Field {
  name: string
  dataTypeID: number
}

/** PostgREST(운영)와 같은 형태: date → 'YYYY-MM-DD', timestamptz → ISO, numeric → number */
export function normalizeRows<T>(res: { rows: T[]; fields?: Field[] }): T[] {
  const fields = res.fields ?? []
  const dateCols = fields.filter((f) => f.dataTypeID === types.DATE).map((f) => f.name)
  const tsCols = fields
    .filter((f) => f.dataTypeID === types.TIMESTAMPTZ || f.dataTypeID === types.TIMESTAMP)
    .map((f) => f.name)
  const numCols = fields.filter((f) => f.dataTypeID === types.NUMERIC).map((f) => f.name)
  if (!dateCols.length && !tsCols.length && !numCols.length) return res.rows
  return res.rows.map((row) => {
    const r = { ...(row as Record<string, unknown>) }
    for (const c of dateCols) if (r[c] instanceof Date) r[c] = (r[c] as Date).toISOString().slice(0, 10)
    for (const c of tsCols) if (r[c] instanceof Date) r[c] = (r[c] as Date).toISOString()
    for (const c of numCols) if (typeof r[c] === 'string') r[c] = Number(r[c])
    return r as T
  })
}

function idbExists(name: string): Promise<boolean> {
  if (typeof indexedDB.databases === 'function') {
    return indexedDB.databases().then((dbs) => dbs.some((d) => d.name === name))
  }
  return new Promise((resolve) => {
    let existed = true
    const req = indexedDB.open(name)
    req.onupgradeneeded = () => {
      existed = false
      req.transaction?.abort()
    }
    req.onsuccess = () => {
      req.result.close()
      resolve(existed)
    }
    req.onerror = () => resolve(false)
  })
}

async function cleanupOld(current: string) {
  if (typeof indexedDB.databases !== 'function') return
  for (const d of await indexedDB.databases()) {
    if (d.name?.startsWith(`/pglite/${LOCAL_DB_PREFIX}`) && d.name !== `/pglite/${current}`)
      indexedDB.deleteDatabase(d.name)
  }
}

/**
 * relaxedDurability에서는 문장마다 IndexedDB 반영을 기다리지 않는다. 쓰기 요청이 끝나면
 * 파일 시스템 동기화를 직접 기다려, 응답한 쓰기는 새로고침·탭 닫기 후에도 남게 한다.
 */
async function flushToIdb(db: PGlite): Promise<void> {
  const fs = (db as unknown as { fs?: { syncToFs?: (relaxed?: boolean) => Promise<void> } }).fs
  if (fs?.syncToFs) await fs.syncToFs(false)
  else await db.syncToFs()
}

async function openDb(name: string): Promise<PGlite> {
  void cleanupOld(name)
  if (await idbExists(`/pglite/${name}`)) {
    const db = await PGlite.create(`idb://${name}`, { relaxedDurability: true })
    if (await isReady(db)) return db
    await buildFresh(db)
    await flushToIdb(db)
    return db
  }
  // 새 DB: 메모리에서 만든 뒤 데이터 디렉터리를 통째로 옮긴다(빠름)
  console.warn('[madb-local] 예시 데이터 생성 중')
  const mem = await PGlite.create()
  await buildFresh(mem)
  const dump = await mem.dumpDataDir('none')
  await mem.close()
  const db = await PGlite.create(`idb://${name}`, { loadDataDir: dump, relaxedDurability: true })
  // 워커가 곧바로 종료돼도(탭 이동) 다음 시작 때 같은 DB를 열 수 있게 즉시 저장한다
  await flushToIdb(db)
  console.warn('[madb-local] 준비 완료')
  return db
}

export function createHost() {
  let dbPromise: Promise<PGlite> | null = null
  const getDb = () => {
    if (!dbPromise) throw new Error('DB가 초기화되지 않았습니다')
    return dbPromise
  }

  return async function handle(req: HostRequest): Promise<HostResponse> {
    try {
      switch (req.op) {
        case 'init':
          dbPromise ??= openDb(req.name)
          await dbPromise
          return { id: req.id, ok: true, result: null }
        case 'rpc': {
          const db = await getDb()
          const result = await withActor(db, { userId: req.userId }, (tx) => callRpc(tx, req.fn, req.args))
          if (req.write) await flushToIdb(db)
          return { id: req.id, ok: true, result }
        }
        case 'select': {
          const db = await getDb()
          const rows = await withActor(db, { userId: req.userId }, async (tx: Queryable) =>
            normalizeRows((await tx.query(req.sql, req.params)) as { rows: unknown[]; fields?: Field[] }),
          )
          return { id: req.id, ok: true, result: rows }
        }
        case 'admin_password_login': {
          // 운영의 Edge Function(admin-login)에 해당. 실패 기록도 저장한다
          const db = await getDb()
          const result = await localAdminPasswordLogin(db, req.password)
          await flushToIdb(db)
          return { id: req.id, ok: true, result }
        }
        case 'admin_query': {
          // 로컬 모드 전용 도구(개발용 사용자 목록·실시간 이벤트 재조회)
          const db = await getDb()
          return { id: req.id, ok: true, result: normalizeRows(await db.query(req.sql, req.params)) }
        }
      }
    } catch (e) {
      return { id: req.id, ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
}

/** 응답을 보낸다. 결과를 복제할 수 없으면 오류 응답이라도 보내 요청이 멈추지 않게 한다 */
export function reply(post: (m: HostResponse) => void, res: HostResponse): void {
  try {
    post(res)
  } catch (e) {
    post({ id: res.id, ok: false, error: `응답 전송 실패: ${e instanceof Error ? e.message : String(e)}` })
  }
}
