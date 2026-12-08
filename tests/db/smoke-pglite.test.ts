import { PGlite } from '@electric-sql/pglite'
import { SUPABASE_SHIM_SQL } from '@/infrastructure/local/supabaseShim'

test('pglite roles + rls', async () => {
  const db = await PGlite.create()
  await db.exec(SUPABASE_SHIM_SQL)
  await db.exec(`create table public.t(id int, owner uuid); alter table public.t enable row level security;
    create policy p on public.t for select using (owner = auth.uid()); grant select on public.t to anon, authenticated;
    insert into public.t values (1, '00000000-0000-0000-0000-000000000001'), (2, null);`)
  await db.exec(
    `select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false); set role authenticated;`,
  )
  const r = await db.query('select id from public.t')
  expect(r.rows).toEqual([{ id: 1 }])
  await expect(db.query('insert into public.t values (3, null)')).rejects.toThrow()
  await db.exec('reset role')
})
