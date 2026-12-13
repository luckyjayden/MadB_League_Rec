/** 기록 엔진 + 실제 DB: 낙관적 반영, 오프라인 대기열, 순서 재전송, 중복 제거, 실행 취소 (인수 테스트 D) */
import { setupSeason, setNow, as, type Fixture, type GameRow } from './fixture'
import { buildDayRotation } from '@/domain/rotation'
import { RecorderEngine } from '@/application/recording/recorderEngine'
import { EventQueue } from '@/infrastructure/offline/eventQueue'
import { playerLine, teamLine } from '@/domain/stats'
import { createTestBackend } from '../support/testBackend'

let f: Fixture
let game: GameRow
let recUser: string

const waitFor = async (cond: () => boolean | Promise<boolean>, ms = 3000) => {
  const start = Date.now()
  while (!(await cond())) {
    if (Date.now() - start > ms) throw new Error('timeout')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const serverCount = async () =>
  (
    await f.db.query<{ n: number }>(`select count(*)::int n from public.stat_events where game_id = $1`, [
      game.id,
    ])
  ).rows[0]!.n

beforeAll(async () => {
  f = await setupSeason()
  const games = await f.games(1)
  game = games[0]!
  const admin = as(f.db, f.adminId)
  for (const slot of ['A', 'B', 'C'] as const) {
    const team = f.teams[slot]
    const mine = games.filter((g) => g.black_team_id === team.id || g.white_team_id === team.id)
    const rot = buildDayRotation(
      team.players,
      mine.map((g) => ({ quarters: g.quarters })),
    )
    const rec = games.find((g) => g.record_team_id === team.id)!
    await admin.rpc('save_submission', {
      p_schedule_id: f.schedules[0]!.id,
      p_team_id: team.id,
      p_submit: false,
      p_payload: {
        attendees: team.players,
        games: mine.map((g, i) => ({
          game_id: g.id,
          entries: rot[i]!.entries,
          lineups: rot[i]!.quarterLineups.map((p, q) => ({ quarter: q + 1, player_ids: p })),
        })),
        record_assignments: [
          { game_id: rec.id, player_id: team.players[1], role: 'scoresheet' },
          { game_id: rec.id, player_id: team.players[2], role: 'scoresheet' },
        ],
      },
    })
  }
  recUser = f.userOf.get(f.teams.C.players[1]!)!
  await setNow(f.db, '2027-03-13T10:00:00+09:00')
  await as(f.db, recUser).rpc('claim_side', { p_game_id: game.id, p_side: 'black' })
})

async function makeEngine(queueName: string) {
  const { backend, ctl } = createTestBackend(f.db, recUser)
  const queue = await EventQueue.open(queueName)
  const engine = new RecorderEngine({
    backend,
    gameId: game.id,
    side: 'black',
    userId: recUser,
    queue,
    retryDelays: [20],
  })
  await engine.start()
  return { engine, ctl, queue }
}

it('입력은 즉시 화면 합계에 반영되고 서버에 전송된다', async () => {
  const { engine } = await makeEngine(`q-${crypto.randomUUID()}`)
  const p = f.teams.A.players[0]!
  const before = await serverCount()
  await engine.record(p, 'fg2', 1)
  expect(playerLine(engine.getState().totals, f.teams.A.id, p).points).toBe(2)
  await waitFor(async () => (await serverCount()) === before + 1)
  await waitFor(() => engine.getState().pendingCount === 0)
  engine.stop()
})

it('오프라인 입력은 대기열에 남고, 재연결 후 순서대로 전송된다', async () => {
  const { engine, ctl, queue } = await makeEngine(`q-${crypto.randomUUID()}`)
  const p = f.teams.A.players[1]!
  const before = await serverCount()
  ctl.offline = true
  await engine.record(p, 'reb', 1)
  await engine.record(p, 'reb', 1)
  await engine.record(p, 'reb', -1)
  await waitFor(() => engine.getState().networkDown)
  expect(engine.getState().pendingCount).toBe(3)
  expect(await queue.count(game.id)).toBe(3)
  expect(playerLine(engine.getState().totals, f.teams.A.id, p).reb).toBe(1)
  expect(await serverCount()).toBe(before)

  ctl.offline = false
  await waitFor(() => engine.getState().pendingCount === 0)
  expect(await serverCount()).toBe(before + 3)
  const rows = await f.db.query<{ delta: number }>(
    `select delta from public.stat_events where game_id = $1 and player_id = $2 and stat = 'reb' order by device_seq`,
    [game.id, p],
  )
  // 순서대로 적용되어 -1이 0 미만 검사에 걸리지 않았다
  expect(rows.rows.map((r) => r.delta)).toEqual([1, 1, -1])
  expect(engine.getState().networkDown).toBe(false)
  engine.stop()
})

it('서버 반영 후 응답이 유실돼 다시 보내도 중복 집계되지 않는다', async () => {
  const { engine, ctl, queue } = await makeEngine(`q-${crypto.randomUUID()}`)
  const p = f.teams.A.players[2]!
  const before = await serverCount()
  ctl.loseNextResponse = true
  await engine.record(p, 'ast', 1)
  await waitFor(() => engine.getState().pendingCount === 0)
  expect(await queue.count(game.id)).toBe(0)
  expect(await serverCount()).toBe(before + 1)
  expect(ctl.rpcCalls.filter((c) => c === 'apply_stat_events').length).toBeGreaterThanOrEqual(2)
  expect(playerLine(engine.getState().totals, f.teams.A.id, p).ast).toBe(1)
  engine.stop()
})

it('0 아래로는 입력되지 않는다', async () => {
  const { engine } = await makeEngine(`q-${crypto.randomUUID()}`)
  expect(await engine.record(f.teams.A.players[4]!, 'blk', -1)).toBe(false)
  expect(engine.getState().pendingCount).toBe(0)
  engine.stop()
})

it('실행 취소는 마지막 유효 입력을 되돌리고 서버에도 취소 이력이 남는다', async () => {
  const { engine } = await makeEngine(`q-${crypto.randomUUID()}`)
  const p = f.teams.A.players[3]!
  const teamBefore = teamLine(engine.getState().totals, f.teams.A.id).points
  await engine.record(p, 'fg3', 1)
  await engine.record(p, 'ft', 1)
  expect(engine.undoTarget()?.stat).toBe('ft')
  await engine.undo()
  expect(engine.undoTarget()?.stat).toBe('fg3')
  expect(teamLine(engine.getState().totals, f.teams.A.id).points).toBe(teamBefore + 3)
  await waitFor(() => engine.getState().pendingCount === 0)
  const s = await f.db.query<{ black_score: number }>(
    `select black_score from public.game_scores where game_id = $1`,
    [game.id],
  )
  expect(s.rows[0]!.black_score).toBe(teamBefore + 3)
  engine.stop()
})

it('서버 반영 후에도 되돌리기는 가장 최근 입력부터 취소한다 (되돌리기 → 새 입력 → 되돌리기)', async () => {
  const { engine } = await makeEngine(`q-${crypto.randomUUID()}`)
  // 이전 입력이 스냅샷으로 들어온 상태를 만든다 (새로고침 후 이어서 기록)
  const p = f.teams.A.players[5]!
  await engine.record(p, 'reb', 1)
  await engine.record(p, 'ast', 1)
  await waitFor(() => engine.getState().pendingCount === 0)
  await engine.reloadSnapshot()

  await engine.undo() // ast 취소
  await engine.record(p, 'stl', 1)
  await waitFor(() => engine.getState().pendingCount === 0)
  // 서버 반영이 끝난 뒤에도 방금 입력한 stl이 되돌리기 대상이어야 한다
  expect(engine.undoTarget()?.stat).toBe('stl')
  await engine.undo()
  await waitFor(() => engine.getState().pendingCount === 0)
  expect(engine.undoTarget()?.stat).toBe('reb')
  const line = playerLine(engine.getState().totals, f.teams.A.id, p)
  expect([line.reb, line.ast, line.stl]).toEqual([1, 0, 0])
  engine.stop()
})

it('앱을 다시 열어도(새로고침) 미전송 기록이 남아 있다가 전송된다', async () => {
  const name = `q-${crypto.randomUUID()}`
  const first = await makeEngine(name)
  first.ctl.offline = true
  await first.engine.record(f.teams.A.players[0]!, 'stl', 1)
  await first.engine.record(f.teams.A.players[0]!, 'stl', 1)
  first.engine.stop()
  first.queue.close()
  const before = await serverCount()

  const second = await makeEngine(name)
  await waitFor(() => second.engine.getState().pendingCount === 0)
  expect(await serverCount()).toBe(before + 2)
  second.engine.stop()
})

it('미전송 기록이 있으면 기록 종료할 수 없다', async () => {
  const { engine, ctl } = await makeEngine(`q-${crypto.randomUUID()}`)
  ctl.offline = true
  await engine.record(f.teams.A.players[0]!, 'fg2', 1)
  await expect(engine.finish()).rejects.toThrow(/미전송 기록 1건/)
  ctl.offline = false
  await waitFor(() => engine.getState().pendingCount === 0)
  engine.stop()
})

it('관전자는 실시간 이벤트를 받아 합계를 갱신한다', async () => {
  const { backend, channels } = createTestBackend(f.db, null)
  const viewer = new RecorderEngine({ backend, gameId: game.id, side: null, userId: null })
  await viewer.start()
  const before = teamLine(viewer.getState().totals, f.teams.A.id).points
  const evt = {
    id: crypto.randomUUID(),
    game_id: game.id,
    team_id: f.teams.A.id,
    player_id: f.teams.A.players[0]!,
    stat: 'fg2' as const,
    delta: 1,
    quarter: 1,
    device_id: 'x',
    device_seq: 1,
    undo_of: null,
  }
  channels.forEach((h) => h.onEvents?.([evt, evt]))
  expect(teamLine(viewer.getState().totals, f.teams.A.id).points).toBe(before + 2)
  expect(await viewer.record(evt.player_id, 'fg2', 1)).toBe(false)
  viewer.stop()
})
