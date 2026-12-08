import type { PGlite } from '@electric-sql/pglite'
import { SUPABASE_SHIM_SQL } from './supabaseShim'
import { MIGRATIONS } from './migrations'

/** PGlite에 Supabase 흉내 스키마와 실제 마이그레이션을 적용한다. */
export async function applySchema(db: PGlite): Promise<void> {
  await db.exec(SUPABASE_SHIM_SQL)
  for (const m of MIGRATIONS) {
    try {
      await db.exec(m.sql)
    } catch (e) {
      throw new Error(`마이그레이션 실패: ${m.name}: ${(e as Error).message}`, { cause: e })
    }
  }
}

export interface Actor {
  /** auth.uid(). null이면 비로그인 방문자(anon) */
  userId: string | null
}

const UUID_RE = /^[0-9a-f-]{36}$/i

/** PGlite와 PGliteWorker 공통으로 쓰는 최소 인터페이스 */
export interface Queryable {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
  exec(sql: string): Promise<unknown>
}
export interface TransactionalDb extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>
}

/**
 * PostgREST처럼 요청 하나를 트랜잭션 하나로 실행하고, 그 안에서만 역할과 JWT sub를 설정한다(set local).
 * 함수가 예외를 던지면 트랜잭션 전체가 롤백된다. 여러 탭이 같은 DB를 써도 설정이 섞이지 않는다.
 */
export async function withActor<T>(db: TransactionalDb, actor: Actor, fn: (tx: Queryable) => Promise<T>): Promise<T> {
  if (actor.userId !== null && !UUID_RE.test(actor.userId)) throw new Error('잘못된 사용자 ID')
  const role = actor.userId ? 'authenticated' : 'anon'
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [actor.userId ?? ''])
    await tx.exec(`set local role ${role}`)
    return fn(tx)
  })
}

const IDENT_RE = /^[a-z_][a-z0-9_]*$/

function toParam(v: unknown): unknown {
  if (v !== null && typeof v === 'object' && !Array.isArray(v)) return JSON.stringify(v)
  if (Array.isArray(v) && v.some((x) => x !== null && typeof x === 'object')) return JSON.stringify(v)
  return v
}

/** select public.fn(p_a => $1, ...) — PostgREST rpc와 같은 이름 기반 인자 호출 */
export async function callRpc<T = unknown>(db: Queryable, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!IDENT_RE.test(fn)) throw new Error(`잘못된 함수 이름: ${fn}`)
  const keys = Object.keys(args).filter((k) => args[k] !== undefined)
  for (const k of keys) if (!IDENT_RE.test(k)) throw new Error(`잘못된 인자 이름: ${k}`)
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as result`
  const res = await db.query<{ result: T }>(
    sql,
    keys.map((k) => toParam(args[k])),
  )
  return res.rows[0]?.result as T
}
