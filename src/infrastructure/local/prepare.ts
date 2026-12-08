import { applySchema, type Queryable, type TransactionalDb } from './pgliteDb'
import { MIGRATIONS } from './migrations'
import { seedExampleSeason } from './seed'

function hash(text: string): string {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(16)
}

export const SCHEMA_HASH = hash(MIGRATIONS.map((m) => m.name + m.sql).join('\n'))
export const LOCAL_DB_PREFIX = 'madb-local'
const GENERATION_KEY = 'madb.local.generation'

/** 로컬 DB 이름: 스키마가 바뀌거나 초기화하면 새 이름(새 DB)을 쓴다 */
export function localDbName(generation: number): string {
  return `${LOCAL_DB_PREFIX}-${SCHEMA_HASH}-${generation}`
}

export function readGeneration(): number {
  try {
    return Number(localStorage.getItem(GENERATION_KEY) ?? '0') || 0
  } catch {
    return 0
  }
}

export function bumpGeneration(): void {
  try {
    localStorage.setItem(GENERATION_KEY, String(readGeneration() + 1))
  } catch {
    /* 저장할 수 없으면 초기화도 할 수 없다 */
  }
}

/** 예시 데이터가 끝까지 만들어진 DB인지 */
export async function isReady(db: Queryable): Promise<boolean> {
  try {
    const res = await db.query<{ value: string }>(`select value from devlocal.meta where key = 'schema_hash'`)
    return res.rows[0]?.value === SCHEMA_HASH
  } catch {
    return false
  }
}

/** 빈 DB에 스키마와 예시 데이터를 만든다 (메모리 DB에서 실행 후 IndexedDB로 옮긴다) */
export async function buildFresh(db: TransactionalDb): Promise<void> {
  await applySchema(db)
  await seedExampleSeason(db)
  await db.exec(
    `create schema if not exists devlocal; create table if not exists devlocal.meta (key text primary key, value text)`,
  )
  await db.query(`insert into devlocal.meta (key, value) values ('schema_hash', $1)`, [SCHEMA_HASH])
}
