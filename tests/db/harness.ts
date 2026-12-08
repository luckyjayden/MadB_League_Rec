import { PGlite } from '@electric-sql/pglite'
import { applySchema, callRpc, withActor } from '@/infrastructure/local/pgliteDb'

export type Db = PGlite

export async function createDb(): Promise<Db> {
  const db = await PGlite.create()
  await applySchema(db)
  return db
}

export function uuid(): string {
  return crypto.randomUUID()
}

let counter = 0

/** auth.users에 사용자를 만들고(트리거로 프로필 생성) 필요하면 관리자·선수 연결 */
export async function createUser(
  db: Db,
  opts: { name?: string; admin?: boolean; playerId?: string } = {},
): Promise<string> {
  const id = uuid()
  counter++
  await db.query(`insert into auth.users (id, raw_user_meta_data) values ($1, $2)`, [
    id,
    JSON.stringify({ name: opts.name ?? `사용자${counter}` }),
  ])
  if (opts.admin) await db.query(`update public.profiles set is_admin = true where id = $1`, [id])
  if (opts.playerId)
    await db.query(`update public.profiles set player_id = $2 where id = $1`, [id, opts.playerId])
  return id
}

export function as(db: Db, userId: string | null) {
  return {
    rpc: <T = unknown>(fn: string, args: Record<string, unknown> = {}) =>
      withActor(db, { userId }, (tx) => callRpc<T>(tx, fn, args)),
    query: <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
      withActor(db, { userId }, async (tx) => (await tx.query<T>(sql, params)).rows),
  }
}

export async function setNow(db: Db, iso: string | null): Promise<void> {
  await db.query(`select set_config('app.now', $1, false)`, [iso ?? ''])
}
