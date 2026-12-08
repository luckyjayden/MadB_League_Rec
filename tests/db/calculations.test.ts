/**
 * 순위·승점·평균 계산이 손 계산과 일치하는지 확인한다 (1단계 완료 조건).
 *
 * 1라운드 1일차 (A·B·C·D):
 *  1경기 A vs B (4Q): A 10 : 6 B, A 엔트리 9명 → A 승점 3×2 = 6
 *  2경기 C vs D (4Q): 8:8 → 연장 2:2 → 10:10 무승부, 각 1점
 *  3경기 C vs B (2Q): B 몰수 → C 승리 승점 2(2배 없음, 득실 0), B 승점 0·득점 0·실점 100
 *  4경기 A vs D (2Q): A 4 : 7 D → D 2점
 * 손 계산:
 *  A 2경기 1승1패 승점 6, 득 14 실 13 (+1)
 *  D 2경기 1승1무 승점 3, 득 17 실 14 (+3)
 *  C 2경기 1승1무 승점 3, 득 10 실 10 (0)
 *  B 2경기 2패   승점 0, 득 6 실 110 (−104)
 *  순위 A(6) > D(3, +3) > C(3, 0) > B(0)
 */
import { addPoints, as, ensureFixtureSeq, setupSeason, type Fixture } from './fixture'

let f: Fixture
let g: Awaited<ReturnType<Fixture['games']>>

beforeAll(async () => {
  f = await setupSeason()
  await ensureFixtureSeq(f.db)
  const admin = as(f.db, f.adminId)
  g = await f.games(1)
  const [g1, g2, g3, g4] = g
  const { A, B, C, D } = f.teams
  expect([g1!.black_team_id, g1!.white_team_id]).toEqual([A.id, B.id])
  expect([g3!.black_team_id, g3!.white_team_id]).toEqual([C.id, B.id])

  // A 1경기 엔트리 9명, 4경기 엔트리 5명 (임시 저장)
  await admin.rpc('save_submission', {
    p_schedule_id: f.schedules[0]!.id,
    p_team_id: A.id,
    p_submit: false,
    p_payload: {
      attendees: A.players.slice(0, 9),
      games: [
        { game_id: g1!.id, entries: A.players.slice(0, 9), lineups: [] },
        { game_id: g4!.id, entries: A.players.slice(0, 5), lineups: [] },
      ],
    },
  })

  // 1경기 A 10 : 6 B
  await addPoints(f, g1!.id, A.id, A.players[0]!, 'fg2', 5)
  await addPoints(f, g1!.id, B.id, B.players[0]!, 'fg3', 2)
  // 2경기 8:8, 연장 2:2
  await addPoints(f, g2!.id, C.id, C.players[0]!, 'fg2', 4)
  await addPoints(f, g2!.id, D.id, D.players[0]!, 'fg2', 4)
  await addPoints(f, g2!.id, C.id, C.players[0]!, 'fg2', 1, 5)
  await addPoints(f, g2!.id, D.id, D.players[0]!, 'ft', 2, 5)
  await f.db.query(`update public.games set overtime_count = 1 where id = $1`, [g2!.id])
  // 4경기 A 4 : 7 D
  await addPoints(f, g4!.id, A.id, A.players[0]!, 'fg2', 2)
  await addPoints(f, g4!.id, D.id, D.players[1]!, 'fg3', 2)
  await addPoints(f, g4!.id, D.id, D.players[1]!, 'ft', 1)

  for (const game of [g1!, g2!, g4!]) await admin.rpc('admin_finalize_game', { p_game_id: game.id })
  await admin.rpc('admin_set_game_forfeit', { p_game_id: g3!.id, p_black: false, p_white: true })
})

it('팀 경기 결과: 승점 2배·무승부·몰수', async () => {
  const rows = await f.db.query<Record<string, unknown>>(
    `select game_no, side, result, points_for, points_against, league_points, double_points, forfeited, opp_forfeited
     from public.team_game_results where season_id = $1 order by game_no, side`,
    [f.seasonId],
  )
  expect(rows.rows).toEqual([
    {
      game_no: 1,
      side: 'black',
      result: 'W',
      points_for: 10,
      points_against: 6,
      league_points: 6,
      double_points: true,
      forfeited: false,
      opp_forfeited: false,
    },
    {
      game_no: 1,
      side: 'white',
      result: 'L',
      points_for: 6,
      points_against: 10,
      league_points: 0,
      double_points: false,
      forfeited: false,
      opp_forfeited: false,
    },
    {
      game_no: 2,
      side: 'black',
      result: 'D',
      points_for: 10,
      points_against: 10,
      league_points: 1,
      double_points: false,
      forfeited: false,
      opp_forfeited: false,
    },
    {
      game_no: 2,
      side: 'white',
      result: 'D',
      points_for: 10,
      points_against: 10,
      league_points: 1,
      double_points: false,
      forfeited: false,
      opp_forfeited: false,
    },
    {
      game_no: 3,
      side: 'black',
      result: 'W',
      points_for: 0,
      points_against: 0,
      league_points: 2,
      double_points: false,
      forfeited: false,
      opp_forfeited: true,
    },
    {
      game_no: 3,
      side: 'white',
      result: 'L',
      points_for: 0,
      points_against: 100,
      league_points: 0,
      double_points: false,
      forfeited: true,
      opp_forfeited: false,
    },
    {
      game_no: 4,
      side: 'black',
      result: 'L',
      points_for: 4,
      points_against: 7,
      league_points: 0,
      double_points: false,
      forfeited: false,
      opp_forfeited: false,
    },
    {
      game_no: 4,
      side: 'white',
      result: 'W',
      points_for: 7,
      points_against: 4,
      league_points: 2,
      double_points: false,
      forfeited: false,
      opp_forfeited: false,
    },
  ])
})

it('팀 순위: 승점 → 득실차', async () => {
  const rows = await f.db.query<Record<string, unknown>>(
    `select slot, rank, games_played, wins, draws, losses, points, points_for, points_against, point_diff
     from public.standings where season_id = $1 order by rank, slot`,
    [f.seasonId],
  )
  expect(rows.rows).toEqual([
    {
      slot: 'A',
      rank: 1,
      games_played: 2,
      wins: 1,
      draws: 0,
      losses: 1,
      points: 6,
      points_for: 14,
      points_against: 13,
      point_diff: 1,
    },
    {
      slot: 'D',
      rank: 2,
      games_played: 2,
      wins: 1,
      draws: 1,
      losses: 0,
      points: 3,
      points_for: 17,
      points_against: 14,
      point_diff: 3,
    },
    {
      slot: 'C',
      rank: 3,
      games_played: 2,
      wins: 1,
      draws: 1,
      losses: 0,
      points: 3,
      points_for: 10,
      points_against: 10,
      point_diff: 0,
    },
    {
      slot: 'B',
      rank: 4,
      games_played: 2,
      wins: 0,
      draws: 0,
      losses: 2,
      points: 0,
      points_for: 6,
      points_against: 110,
      point_diff: -104,
    },
  ])
})

it('개인 평균: 소속 팀 경기 수 기준, 몰수 상대 경기 제외, 엔트리 미포함 경기 포함', async () => {
  const q = async (pid: string) =>
    (
      await f.db.query<{ games: number; points: number; points_avg: string; fg3_avg: string }>(
        `select games, points, points_avg::text, fg3_avg::text from public.player_season_stats where player_id = $1`,
        [pid],
      )
    ).rows[0]
  // A 1번: 10 + 4 = 14점 / 2경기
  expect(await q(f.teams.A.players[0]!)).toMatchObject({ games: 2, points: 14, points_avg: '7.00' })
  // A 10번: 엔트리에 없었지만 팀 경기 수 2로 나눈다
  expect(await q(f.teams.A.players[9]!)).toMatchObject({ games: 2, points: 0, points_avg: '0.00' })
  // C 1번: 10점 / 1경기 (몰수 상대 경기 제외)
  expect(await q(f.teams.C.players[0]!)).toMatchObject({ games: 1, points: 10, points_avg: '10.00' })
  // B 1번: 6점 / 2경기 (몰수당한 자기 경기는 기록 0으로 포함 — ASSUMPTION D-012)
  expect(await q(f.teams.B.players[0]!)).toMatchObject({
    games: 2,
    points: 6,
    points_avg: '3.00',
    fg3_avg: '1.00',
  })
  // D 2번: 7점 / 2경기
  expect(await q(f.teams.D.players[1]!)).toMatchObject({ games: 2, points: 7, points_avg: '3.50' })
})

it('몰수 처리 값은 설정에서 바꿀 수 있다', async () => {
  const admin = as(f.db, f.adminId)
  await admin.rpc('admin_update_forfeit_settings', {
    p_season_id: f.seasonId,
    p_points: 0,
    p_score: 20,
    p_conceded: 50,
  })
  const b = (
    await f.db.query<{ points_for: number; points_against: number }>(
      `select points_for, points_against from public.standings where season_id = $1 and slot = 'B'`,
      [f.seasonId],
    )
  ).rows[0]
  expect(b).toEqual({ points_for: 26, points_against: 60 })
  await admin.rpc('admin_update_forfeit_settings', {
    p_season_id: f.seasonId,
    p_points: 0,
    p_score: 0,
    p_conceded: 100,
  })
})

it('경기 점수 뷰와 TS 합계 계산이 같다', async () => {
  const { computeTotals, teamLine } = await import('@/domain/stats')
  const events = (
    await f.db.query<{
      id: string
      team_id: string
      player_id: string
      stat: 'fg2'
      delta: number
      quarter: number
    }>(`select id, team_id, player_id, stat, delta, quarter from public.stat_events where game_id = $1`, [
      g[1]!.id,
    ])
  ).rows
  const t = computeTotals(events)
  const s = (
    await f.db.query<{ black_score: number; white_score: number }>(
      `select * from public.game_scores where game_id = $1`,
      [g[1]!.id],
    )
  ).rows[0]!
  expect(teamLine(t, g[1]!.black_team_id).points).toBe(s.black_score)
  expect(teamLine(t, g[1]!.white_team_id).points).toBe(s.white_score)
})
