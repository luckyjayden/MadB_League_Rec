/** 플레이오프: 순위로 4강 대진, 재연장·승부 자유투, 결승 자동 배정, 우승, 개인 기록 제외 */
import { addPoints, as, ensureFixtureSeq, setupSeason, teamSlotOf, type Fixture } from './fixture'

let f: Fixture

beforeAll(async () => {
  f = await setupSeason()
  await ensureFixtureSeq(f.db)
  const admin = as(f.db, f.adminId)
  // 정규 1일차만 결과를 만든다: A 2승, D 1승1패, C 1승1패, B 2패
  const g = await f.games(1)
  const { A, C, D } = f.teams
  await addPoints(f, g[0]!.id, A.id, A.players[0]!, 'fg2', 3) // A 6:0 B
  await addPoints(f, g[1]!.id, D.id, D.players[0]!, 'fg2', 2) // C 0:4 D
  await addPoints(f, g[2]!.id, C.id, C.players[0]!, 'fg2', 1) // C 2:0 B
  await addPoints(f, g[3]!.id, A.id, A.players[0]!, 'fg2', 1) // A 2:0 D
  for (const game of g) await admin.rpc('admin_finalize_game', { p_game_id: game.id })
})

it('정규 경기가 남아 있으면 대진을 만들 수 없다(강제 옵션 제외)', async () => {
  await expect(as(f.db, f.adminId).rpc('admin_fill_playoffs', { p_season_id: f.seasonId })).rejects.toThrow(
    /정규 경기/,
  )
})

it('4강: 1위 vs 4위, 3위 vs 2위 (블랙 vs 화이트)', async () => {
  // A 5점(4Q승 3 + 2Q승 2), D 3점(4Q승), C 2점(2Q승), B 0점
  const r = await as(f.db, f.adminId).rpc<{ ranked: string[] }>('admin_fill_playoffs', {
    p_season_id: f.seasonId,
    p_force: true,
  })
  expect(r.ranked.map((id) => teamSlotOf(f, id))).toEqual(['A', 'D', 'C', 'B'])
  const po = await f.games(10)
  expect(
    po.map((g) => [
      g.kind,
      g.black_team_id && teamSlotOf(f, g.black_team_id),
      g.white_team_id && teamSlotOf(f, g.white_team_id),
    ]),
  ).toEqual([
    ['semifinal', 'A', 'B'],
    ['semifinal', 'C', 'D'],
    ['final', null, null],
  ])
})

it('플레이오프 동점: 승부 자유투 승자 입력 전에는 확정되지 않고, 자유투 득점은 점수에 넣지 않는다', async () => {
  const admin = as(f.db, f.adminId)
  const [s1, s2] = await f.games(10)
  const { A, B, C, D } = f.teams
  await addPoints(f, s1!.id, A.id, A.players[0]!, 'fg2', 2) // A 4:2 B
  await addPoints(f, s1!.id, B.id, B.players[0]!, 'fg2', 1)
  await admin.rpc('admin_finalize_game', { p_game_id: s1!.id })

  await addPoints(f, s2!.id, C.id, C.players[0]!, 'fg2', 2) // C 4:4 D
  await addPoints(f, s2!.id, D.id, D.players[0]!, 'fg2', 2)
  await f.db.query(`update public.games set status = 'live' where id = $1`, [s2!.id])
  await expect(admin.rpc('admin_finalize_game', { p_game_id: s2!.id })).rejects.toThrow(/TIE_NEEDS_OVERTIME/)
  expect(await admin.rpc('add_overtime', { p_game_id: s2!.id, p_expected_count: 0 })).toBe(1)
  // 플레이오프는 재연장 가능
  expect(await admin.rpc('add_overtime', { p_game_id: s2!.id, p_expected_count: 1 })).toBe(2)
  await expect(admin.rpc('admin_finalize_game', { p_game_id: s2!.id })).rejects.toThrow(/TIE_NEEDS_SHOOTOUT/)
  await admin.rpc('set_shootout_winner', { p_game_id: s2!.id, p_team_id: D.id })
  await admin.rpc('admin_finalize_game', { p_game_id: s2!.id })
  const res = await f.db.query(
    `select side, result, points_for from public.team_game_results where game_id = $1 order by side`,
    [s2!.id],
  )
  expect(res.rows).toEqual([
    { side: 'black', result: 'L', points_for: 4 },
    { side: 'white', result: 'W', points_for: 4 },
  ])
})

it('4강이 끝나면 결승(4강1 승자 vs 4강2 승자)과 담당 팀(4강 패자)이 채워지고, 결승 승자가 우승', async () => {
  const final = (await f.games(10))[2]!
  expect(
    [final.black_team_id, final.white_team_id, final.record_team_id, final.referee_team_id].map((id) =>
      teamSlotOf(f, id),
    ),
  ).toEqual(['A', 'D', 'B', 'C'])
  await addPoints(f, final.id, f.teams.D.id, f.teams.D.players[0]!, 'fg3', 1)
  await as(f.db, f.adminId).rpc('admin_finalize_game', { p_game_id: final.id })
  const s = await f.db.query<{ champion_team_id: string; status: string }>(
    `select champion_team_id, status from public.seasons where id = $1`,
    [f.seasonId],
  )
  expect(s.rows[0]).toEqual({ champion_team_id: f.teams.D.id, status: 'completed' })
})

it('플레이오프 기록은 팀 순위와 개인 기록에 들어가지 않는다', async () => {
  const st = await f.db.query(
    `select slot, games_played, points from public.standings where season_id = $1 order by slot`,
    [f.seasonId],
  )
  expect(st.rows).toEqual([
    { slot: 'A', games_played: 2, points: 5 },
    { slot: 'B', games_played: 2, points: 0 },
    { slot: 'C', games_played: 2, points: 2 },
    { slot: 'D', games_played: 2, points: 3 },
  ])
  const a1 = await f.db.query(`select games, points from public.player_season_stats where player_id = $1`, [
    f.teams.A.players[0],
  ])
  expect(a1.rows[0]).toEqual({ games: 2, points: 8 })
})

it('확정 해제(관리자)하면 우승도 취소된다', async () => {
  const final = (await f.games(10))[2]!
  await as(f.db, f.adminId).rpc('admin_reopen_game', { p_game_id: final.id })
  const s = await f.db.query(`select champion_team_id, status from public.seasons where id = $1`, [
    f.seasonId,
  ])
  expect(s.rows[0]).toEqual({ champion_team_id: null, status: 'active' })
})
