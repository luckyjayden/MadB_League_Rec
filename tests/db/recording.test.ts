/** 기록지 서버 규칙: 편 점유, 멱등 이벤트, 0 미만 금지, 실행 취소, 연장, 확정 (2단계, 인수 테스트 C·D) */
import { as, setNow, setupSeason, type Fixture, type GameRow } from './fixture'
import { buildDayRotation } from '@/domain/rotation'

let f: Fixture
let game: GameRow
let blackRec: string
let whiteRec: string
let outsider: string
const DEVICE_B = 'device-black'
const DEVICE_W = 'device-white'
let seqB = 0
let seqW = 0

type Ack = { id: string; status: string; reason?: string }

beforeAll(async () => {
  f = await setupSeason()
  const admin = as(f.db, f.adminId)
  const games = await f.games(1)
  game = games[0]! // A vs B, 기록 C
  const C = f.teams.C
  // 모든 팀 제출 (관리자 대리)
  for (const slot of ['A', 'B', 'C', 'D'] as const) {
    const team = f.teams[slot]
    const mine = games.filter((g) => g.black_team_id === team.id || g.white_team_id === team.id)
    const rot = buildDayRotation(
      team.players,
      mine.map((g) => ({ quarters: g.quarters })),
    )
    const rec = games.find((g) => g.record_team_id === team.id)!
    const ref = games.find((g) => g.referee_team_id === team.id)!
    await admin.rpc('save_submission', {
      p_schedule_id: f.schedules[0]!.id,
      p_team_id: team.id,
      p_submit: true,
      p_payload: {
        attendees: team.players,
        games: mine.map((g, i) => ({
          game_id: g.id,
          entries: rot[i]!.entries,
          lineups: rot[i]!.quarterLineups.map((p, q) => ({ quarter: q + 1, player_ids: p })),
        })),
        record_assignments: [
          { game_id: rec.id, player_id: team.players[9], role: 'scoreboard' },
          { game_id: rec.id, player_id: team.players[1], role: 'scoresheet' },
          { game_id: rec.id, player_id: team.players[2], role: 'scoresheet' },
        ],
        referee_assignments: [3, 4, 5].map((i) => ({ game_id: ref.id, player_id: team.players[i] })),
      },
    })
  }
  blackRec = f.userOf.get(C.players[1]!)!
  whiteRec = f.userOf.get(C.players[2]!)!
  outsider = f.userOf.get(C.players[3]!)!
})

afterAll(async () => setNow(f.db, null))

const A = () => f.teams.A
const B = () => f.teams.B

function ev(
  team: 'A' | 'B',
  player: number,
  stat: string,
  delta = 1,
  quarter = 1,
  extra: Record<string, unknown> = {},
) {
  const isA = team === 'A'
  return {
    id: crypto.randomUUID(),
    game_id: game.id,
    team_id: isA ? A().id : B().id,
    player_id: (isA ? A() : B()).players[player],
    stat,
    delta,
    quarter,
    device_id: isA ? DEVICE_B : DEVICE_W,
    device_seq: isA ? ++seqB : ++seqW,
    client_created_at: new Date().toISOString(),
    ...extra,
  }
}

const apply = (user: string, events: unknown[]) =>
  as(f.db, user).rpc<Ack[]>('apply_stat_events', { p_events: events })
const score = async () =>
  (
    await f.db.query<{ black_score: number; white_score: number }>(
      `select * from public.game_scores where game_id = $1`,
      [game.id],
    )
  ).rows[0]!

describe('기록 시작', () => {
  it('경기 당일이 아니면 기록을 시작할 수 없다', async () => {
    await setNow(f.db, '2027-03-12T23:59:00+09:00')
    await expect(
      as(f.db, blackRec).rpc('claim_side', { p_game_id: game.id, p_side: 'black' }),
    ).rejects.toThrow(/NOT_GAME_DAY/)
  })

  it('배정된 기록지 담당이 아니면 시작할 수 없다', async () => {
    await setNow(f.db, '2027-03-13T10:00:00+09:00')
    await expect(
      as(f.db, outsider).rpc('claim_side', { p_game_id: game.id, p_side: 'black' }),
    ).rejects.toThrow(/FORBIDDEN/)
    const player = f.userOf.get(A().players[0]!)!
    await expect(as(f.db, player).rpc('claim_side', { p_game_id: game.id, p_side: 'black' })).rejects.toThrow(
      /FORBIDDEN/,
    )
  })

  it('편을 점유하면 경기가 LIVE가 되고, 1쿼터 출전 5명이 배치된다', async () => {
    const side = await as(f.db, blackRec).rpc<{ on_court: string[]; current_quarter: number }>('claim_side', {
      p_game_id: game.id,
      p_side: 'black',
    })
    expect(side.current_quarter).toBe(1)
    expect(side.on_court).toEqual(A().players.slice(0, 5))
    const g = await f.db.query<{ status: string }>(`select status from public.games where id = $1`, [game.id])
    expect(g.rows[0]!.status).toBe('live')
  })

  it('이미 맡은 편은 다른 기록자가 고를 수 없고, 한 사람은 한 편만', async () => {
    await expect(
      as(f.db, whiteRec).rpc('claim_side', { p_game_id: game.id, p_side: 'black' }),
    ).rejects.toThrow(/SIDE_TAKEN/)
    await expect(
      as(f.db, blackRec).rpc('claim_side', { p_game_id: game.id, p_side: 'white' }),
    ).rejects.toThrow(/ALREADY_RECORDING/)
    // 같은 사람이 다시 들어오면 그대로 이어서
    await as(f.db, blackRec).rpc('claim_side', { p_game_id: game.id, p_side: 'black' })
    await as(f.db, whiteRec).rpc('claim_side', { p_game_id: game.id, p_side: 'white' })
  })
})

describe('기록 이벤트', () => {
  it('+1 이벤트가 반영되고 점수가 계산된다', async () => {
    const acks = await apply(blackRec, [ev('A', 0, 'fg2'), ev('A', 1, 'fg3'), ev('A', 1, 'foul')])
    expect(acks.map((a) => a.status)).toEqual(['applied', 'applied', 'applied'])
    expect(await score()).toEqual({ game_id: game.id, black_score: 5, white_score: 0 })
  })

  it('같은 이벤트를 여러 번 보내도 한 번만 집계된다 (ID·기기 순번)', async () => {
    const e = ev('A', 2, 'ft')
    expect((await apply(blackRec, [e]))[0]!.status).toBe('applied')
    expect((await apply(blackRec, [e, e]))!.map((a) => a.status)).toEqual(['duplicate', 'duplicate'])
    // 다른 ID라도 같은 기기 순번이면 중복
    expect((await apply(blackRec, [{ ...e, id: crypto.randomUUID() }]))[0]!.status).toBe('duplicate')
    expect((await score()).black_score).toBe(6)
  })

  it('상대 팀 기록은 쓸 수 없다', async () => {
    const acks = await apply(blackRec, [ev('B', 0, 'fg2')])
    expect(acks[0]).toMatchObject({ status: 'rejected', reason: 'FORBIDDEN' })
  })

  it('배정되지 않은 사용자는 쓸 수 없다', async () => {
    const acks = await apply(outsider, [ev('A', 0, 'fg2')])
    expect(acks[0]).toMatchObject({ status: 'rejected', reason: 'FORBIDDEN' })
  })

  it('0 아래로 내려가지 않는다', async () => {
    const acks = await apply(whiteRec, [ev('B', 0, 'reb', -1)])
    expect(acks[0]).toMatchObject({ status: 'rejected', reason: 'BELOW_ZERO' })
    const ok = await apply(whiteRec, [ev('B', 0, 'reb', 1), ev('B', 0, 'reb', -1), ev('B', 0, 'reb', -1)])
    expect(ok.map((a) => a.status)).toEqual(['applied', 'applied', 'rejected'])
  })

  it('쿼터 범위·항목·팀 소속을 검증한다', async () => {
    const acks = await apply(blackRec, [
      ev('A', 0, 'fg2', 1, 5),
      ev('A', 0, 'dunk'),
      { ...ev('A', 0, 'fg2'), player_id: f.teams.C.players[0] },
    ])
    expect(acks.map((a) => a.reason)).toEqual(['INVALID_QUARTER', 'INVALID_STAT', 'PLAYER_NOT_IN_TEAM'])
  })

  it('실행 취소는 원본을 지우지 않고 보상 이벤트로 남는다', async () => {
    const target = ev('A', 3, 'fg3')
    await apply(blackRec, [target])
    expect((await score()).black_score).toBe(9)
    const undo = { ...ev('A', 3, 'fg3'), undo_of: target.id }
    expect((await apply(blackRec, [undo]))[0]!.status).toBe('applied')
    expect((await score()).black_score).toBe(6)
    const rows = await f.db.query(
      `select delta, undo_of from public.stat_events where id in ($1, $2) order by delta`,
      [target.id, undo.id],
    )
    expect(rows.rows).toEqual([
      { delta: -1, undo_of: target.id },
      { delta: 1, undo_of: null },
    ])
    // 두 번 취소, 취소의 취소는 거부
    expect((await apply(blackRec, [{ ...ev('A', 3, 'fg3'), undo_of: target.id }]))[0]!.reason).toBe(
      'ALREADY_UNDONE',
    )
    expect((await apply(blackRec, [{ ...ev('A', 3, 'fg3'), undo_of: undo.id }]))[0]!.reason).toBe(
      'CANNOT_UNDO_UNDO',
    )
  })

  it('쿼터 전환과 선수 교체는 기록자만', async () => {
    await as(f.db, blackRec).rpc('set_side_state', {
      p_game_id: game.id,
      p_side: 'black',
      p_quarter: 2,
      p_on_court: A().players.slice(5, 10),
    })
    await expect(
      as(f.db, whiteRec).rpc('set_side_state', {
        p_game_id: game.id,
        p_side: 'black',
        p_quarter: 3,
        p_on_court: [],
      }),
    ).rejects.toThrow(/FORBIDDEN/)
    await expect(
      as(f.db, blackRec).rpc('set_side_state', {
        p_game_id: game.id,
        p_side: 'black',
        p_quarter: 2,
        p_on_court: [f.teams.C.players[0]],
      }),
    ).rejects.toThrow(/팀 소속/)
  })
})

describe('연장과 확정', () => {
  it('점수가 다르면 연장을 추가할 수 없다', async () => {
    await expect(
      as(f.db, blackRec).rpc('add_overtime', { p_game_id: game.id, p_expected_count: 0 }),
    ).rejects.toThrow(/NOT_TIED/)
  })

  it('양 팀 모두 종료해야 확정되며, 동점이면 연장을 요구한다', async () => {
    // 화이트 6점 맞추기 → 6:6
    await apply(whiteRec, [ev('B', 0, 'fg3', 1, 4), ev('B', 1, 'fg3', 1, 4)])
    expect(await score()).toMatchObject({ black_score: 6, white_score: 6 })
    expect(await as(f.db, blackRec).rpc('finish_side', { p_game_id: game.id, p_side: 'black' })).toBe(
      'waiting',
    )
    // 한쪽만 종료하면 아직 확정 아님
    expect(
      (await f.db.query<{ status: string }>(`select status from public.games where id = $1`, [game.id]))
        .rows[0]!.status,
    ).toBe('live')
    // 종료한 편은 더 이상 입력할 수 없음
    expect((await apply(blackRec, [ev('A', 0, 'fg2')]))[0]!.reason).toBe('FORBIDDEN')
    await expect(
      as(f.db, whiteRec).rpc('finish_side', { p_game_id: game.id, p_side: 'white' }),
    ).rejects.toThrow(/TIE_NEEDS_OVERTIME/)
  })

  it('연장 추가는 멱등이고 양 편의 종료 상태를 되돌린다', async () => {
    expect(await as(f.db, whiteRec).rpc('add_overtime', { p_game_id: game.id, p_expected_count: 0 })).toBe(1)
    // 상대가 같은 시점에 누른 요청은 그대로 1을 돌려받는다
    expect(await as(f.db, blackRec).rpc('add_overtime', { p_game_id: game.id, p_expected_count: 0 })).toBe(1)
    const sides = await f.db.query<{ finished_at: string | null; current_quarter: number }>(
      `select finished_at, current_quarter from public.game_sides where game_id = $1`,
      [game.id],
    )
    expect(sides.rows.every((s) => s.finished_at === null && s.current_quarter === 5)).toBe(true)
    // 연장(5쿼터) 입력 가능, 팀파울은 0부터
    const acks = await apply(blackRec, [ev('A', 0, 'foul', 1, 5), ev('A', 0, 'fg2', 1, 5)])
    expect(acks.map((a) => a.status)).toEqual(['applied', 'applied'])
    const fouls = await f.db.query(
      `select quarter, fouls from public.game_team_fouls where game_id = $1 and team_id = $2 order by quarter`,
      [game.id, A().id],
    )
    expect(fouls.rows).toEqual([
      { quarter: 1, fouls: 1 },
      { quarter: 5, fouls: 1 },
    ])
  })

  it('정규 경기는 연장 1회까지', async () => {
    await apply(whiteRec, [ev('B', 0, 'fg2', 1, 5)])
    await expect(
      as(f.db, blackRec).rpc('add_overtime', { p_game_id: game.id, p_expected_count: 1 }),
    ).rejects.toThrow(/연장 1회/)
  })

  it('연장까지 동점이면 무승부로 확정되고, 확정 후에는 관리자만 수정한다', async () => {
    expect(await as(f.db, blackRec).rpc('finish_side', { p_game_id: game.id, p_side: 'black' })).toBe(
      'waiting',
    )
    // 기록 종료 취소 후 다시 종료
    await as(f.db, blackRec).rpc('reopen_side', { p_game_id: game.id, p_side: 'black' })
    await as(f.db, blackRec).rpc('finish_side', { p_game_id: game.id, p_side: 'black' })
    expect(await as(f.db, whiteRec).rpc('finish_side', { p_game_id: game.id, p_side: 'white' })).toBe(
      'finalized',
    )
    const r = await f.db.query(
      `select side, result, league_points from public.team_game_results where game_id = $1 order by side`,
      [game.id],
    )
    // A 엔트리 10명, B 엔트리 10명 → 무승부 1점 × 2배
    expect(r.rows).toEqual([
      { side: 'black', result: 'D', league_points: 2 },
      { side: 'white', result: 'D', league_points: 2 },
    ])
    expect((await apply(whiteRec, [ev('B', 0, 'fg2', 1, 5)]))[0]!.reason).toBe('FORBIDDEN')
    await expect(
      as(f.db, whiteRec).rpc('reopen_side', { p_game_id: game.id, p_side: 'white' }),
    ).rejects.toThrow(/GAME_CLOSED/)

    const fix = ev('B', 0, 'fg2', 1, 5)
    expect((await apply(f.adminId, [fix]))[0]!.status).toBe('applied')
    const log = await f.db.query(`select action from public.change_log where target_id = $1`, [fix.id])
    expect(log.rows).toEqual([{ action: 'admin_correction' }])
    const r2 = await f.db.query(
      `select side, result from public.team_game_results where game_id = $1 order by side`,
      [game.id],
    )
    expect(r2.rows).toEqual([
      { side: 'black', result: 'L' },
      { side: 'white', result: 'W' },
    ])
  })

  it('스냅샷은 경기·편·이벤트 전체를 준다 (방문자 포함)', async () => {
    const snap = await as(f.db, null).rpc<{ game: { status: string }; sides: unknown[]; events: unknown[] }>(
      'get_game_snapshot',
      { p_game_id: game.id },
    )
    expect(snap.game.status).toBe('finalized')
    expect(snap.sides).toHaveLength(2)
    const n = await f.db.query<{ n: number }>(
      `select count(*)::int n from public.stat_events where game_id = $1`,
      [game.id],
    )
    expect(snap.events).toHaveLength(n.rows[0]!.n)
  })
})
