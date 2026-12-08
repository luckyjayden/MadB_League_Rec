/// <reference lib="webworker" />
/**
 * 로컬 모드 DB 워커. 같은 이름의 DB를 쓰는 탭들이 PGlite 하나를 공유한다(리더 선출).
 * 새 DB는 메모리에서 스키마·예시 데이터를 만든 뒤 데이터 디렉터리를 통째로 IndexedDB에 넣는다.
 * 이후 쓰기는 IndexedDB 동기화를 기다리지 않는다(relaxedDurability). 열린 DB를 지우지 않는다.
 */
import { PGlite } from '@electric-sql/pglite'
import { worker } from '@electric-sql/pglite/worker'
import { LOCAL_DB_PREFIX, buildFresh, isReady } from './prepare'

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

/** 지난 스키마·초기화 이전 DB 정리 (열려 있지 않은 것만 지워진다) */
async function cleanupOld(current: string) {
  if (typeof indexedDB.databases !== 'function') return
  for (const d of await indexedDB.databases()) {
    if (d.name && d.name.startsWith(`/pglite/${LOCAL_DB_PREFIX}`) && d.name !== `/pglite/${current}`) {
      indexedDB.deleteDatabase(d.name)
    }
  }
}

worker({
  async init(options) {
    const name = String((options.meta as { name?: string } | undefined)?.name ?? `${LOCAL_DB_PREFIX}-default`)
    try {
      void cleanupOld(name)
      if (await idbExists(`/pglite/${name}`)) {
        const db = await PGlite.create(`idb://${name}`, { relaxedDurability: true })
        if (await isReady(db)) return db
        // 만들다 중단된 DB: 그 자리에서 다시 만든다(드묾)
        await buildFresh(db)
        return db
      }
      console.warn('[madb-local] 예시 데이터 생성 중')
      const mem = await PGlite.create()
      await buildFresh(mem)
      const dump = await mem.dumpDataDir('none')
      await mem.close()
      const db = await PGlite.create(`idb://${name}`, { loadDataDir: dump, relaxedDurability: true })
      console.warn('[madb-local] 준비 완료')
      return db
    } catch (e) {
      console.error('[madb-local] DB 준비 실패', e)
      throw e
    }
  },
})
