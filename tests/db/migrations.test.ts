import { createDb } from './harness'
import { MIGRATIONS } from '@/infrastructure/local/migrations'

describe('마이그레이션', () => {
  it('빈 DB에 처음부터 다시 적용할 수 있다', async () => {
    expect(MIGRATIONS.length).toBeGreaterThanOrEqual(7)
    const a = await createDb()
    const b = await createDb()
    const tables = `select table_name from information_schema.tables where table_schema = 'public' order by 1`
    expect((await a.query(tables)).rows).toEqual((await b.query(tables)).rows)
    expect((await a.query(tables)).rows.length).toBeGreaterThan(15)
  })

  it('모든 public 테이블에 RLS가 켜져 있다', async () => {
    const db = await createDb()
    const res = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    )
    expect(res.rows).toEqual([])
  })
})
