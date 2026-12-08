import { createDb } from './harness'
import { seedExampleSeason } from '@/infrastructure/local/seed'

describe('예시 시즌 seed', () => {
  it('정규 8회 기록과 오늘 일정이 만들어지고 계산 뷰가 동작한다', async () => {
    const db = await createDb()
    const r = await seedExampleSeason(db, { today: '2027-03-13' })
    const games = await db.query<{ status: string; n: number }>(
      `select g.status, count(*)::int n from public.games g join public.schedules s on s.id = g.schedule_id
       where s.season_id = $1 group by 1 order by 1`,
      [r.seasonId],
    )
    expect(games.rows).toEqual([
      { status: 'finalized', n: 30 },
      { status: 'forfeit', n: 2 },
      { status: 'scheduled', n: 7 },
    ])
    const st = await db.query<{ games_played: number; rank: number }>(
      `select * from public.standings where season_id = $1 order by rank`,
      [r.seasonId],
    )
    expect(st.rows).toHaveLength(4)
    expect(st.rows.reduce((a, b) => a + b.games_played, 0)).toBe(64)
    const draws = await db.query(`select * from public.team_game_results where result = 'D'`)
    expect(draws.rows.length).toBeGreaterThanOrEqual(2)
    const doubles = await db.query(`select * from public.team_game_results where double_points`)
    expect(doubles.rows.length).toBeGreaterThanOrEqual(2)
    const avg = await db.query(
      `select * from public.player_season_stats where season_id = $1 and games > 0`,
      [r.seasonId],
    )
    expect(avg.rows.length).toBe(40)
  })
})
