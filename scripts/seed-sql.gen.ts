/**
 * supabase/seed.sql 생성: 예시 시즌을 PGlite에서 만든 뒤 public 데이터만 INSERT 문으로 내보낸다.
 * 실행: npm run seed:sql
 * - auth.users·profiles·변경 이력은 넣지 않는다(실제 Supabase Auth 계정이 필요). 사용자 FK는 null.
 * - 운영 DB에는 적용하지 않는다(`supabase db reset`로 로컬 개발 DB에만).
 */
import { writeFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { applySchema } from '@/infrastructure/local/pgliteDb'
import { seedExampleSeason } from '@/infrastructure/local/seed'

const TABLES = [
  'players',
  'seasons',
  'teams',
  'draft_picks',
  'schedules',
  'games',
  'submissions',
  'attendees',
  'entries',
  'quarter_lineups',
  'record_assignments',
  'referee_assignments',
  'stat_events',
] as const
const NULL_USER_COLS: Record<string, string[]> = {
  submissions: ['submitted_by'],
  stat_events: ['recorder_user_id'],
}

test('seed.sql 생성', async () => {
  const db = await PGlite.create()
  await applySchema(db)
  await seedExampleSeason(db, { today: '2027-03-13' })
  const out: string[] = [
    '-- 자동 생성 파일: npm run seed:sql (직접 고치지 마세요)',
    '-- 로컬 Supabase 개발 DB 전용 예시 데이터. 운영 DB에 적용하지 않습니다.',
    '-- 기준일 2027-03-13: 지난 일정 8회 확정, 9번째 일정이 기준일, 2주 뒤 플레이오프.',
    'begin;',
    'alter table public.seasons drop constraint if exists seasons_champion_fk;',
  ]
  for (const t of TABLES) {
    const cols = NULL_USER_COLS[t] ?? []
    const sel = cols.length
      ? `(to_jsonb(x) || jsonb_build_object(${cols.map((c) => `'${c}', null`).join(', ')}))`
      : 'to_jsonb(x)'
    const res = await db.query<{ data: unknown }>(
      `select coalesce(jsonb_agg(${sel}), '[]') as data from public.${t} x`,
    )
    const json = JSON.stringify(res.rows[0]!.data).replace(/'/g, "''")
    out.push(`insert into public.${t} select * from jsonb_populate_recordset(null::public.${t}, '${json}');`)
  }
  out.push(
    'alter table public.seasons add constraint seasons_champion_fk foreign key (champion_team_id) references public.teams (id) on delete set null;',
    'commit;',
    '',
  )
  writeFileSync(new URL('../supabase/seed.sql', import.meta.url), out.join('\n'))
  // 생성된 seed가 빈 스키마에 그대로 들어가는지 확인
  const check = await PGlite.create()
  await applySchema(check)
  await check.exec(out.join('\n'))
  const n = await check.query<{ n: number }>(`select count(*)::int n from public.stat_events`)
  expect(n.rows[0]!.n).toBeGreaterThan(1000)
})
