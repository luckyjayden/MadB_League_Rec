/** RLS·서버 권한 허용/거부 테스트 (1·3단계 완료 조건, 인수 테스트 A) */
import { as, setNow, setupSeason, type Fixture } from './fixture'
import { buildDayRotation } from '@/domain/rotation'

let f: Fixture

beforeAll(async () => {
  f = await setupSeason()
})
afterEach(async () => {
  await setNow(f.db, null)
})

const anyPlayer = () => f.teams.B.players[3]!

describe('방문자(비로그인)', () => {
  it('공개 데이터는 조회할 수 있다', async () => {
    const anon = as(f.db, null)
    expect((await anon.query(`select * from public.players`)).length).toBe(40)
    expect((await anon.query(`select * from public.standings`)).length).toBe(4)
    expect((await anon.query(`select * from public.games`)).length).toBe(39)
  })

  it('비공개 데이터(프로필·변경 이력)는 보이지 않는다', async () => {
    const anon = as(f.db, null)
    expect(await anon.query(`select * from public.profiles`)).toEqual([])
    expect(await anon.query(`select * from public.change_log`)).toEqual([])
  })

  it('직접 쓰기와 쓰기 RPC는 모두 거부된다', async () => {
    const anon = as(f.db, null)
    await expect(anon.query(`insert into public.players (name) values ('침입자')`)).rejects.toThrow(
      /permission denied/,
    )
    await expect(anon.query(`update public.games set status = 'finalized'`)).rejects.toThrow(
      /permission denied/,
    )
    await expect(anon.query(`delete from public.stat_events`)).rejects.toThrow(/permission denied/)
    await expect(anon.rpc('admin_add_players', { p_names: ['x'] })).rejects.toThrow(/FORBIDDEN/)
    await expect(
      anon.rpc('save_submission', {
        p_schedule_id: f.schedules[0]!.id,
        p_team_id: f.teams.A.id,
        p_payload: {},
        p_submit: false,
      }),
    ).rejects.toThrow(/FORBIDDEN/)
    await expect(anon.rpc('apply_stat_events', { p_events: [] })).rejects.toThrow(/FORBIDDEN/)
    await expect(
      anon.rpc('claim_side', { p_game_id: (await f.games(1))[0]!.id, p_side: 'black' }),
    ).rejects.toThrow(/FORBIDDEN/)
  })

  it('내부 함수(예약 몰수 처리 등)는 직접 호출할 수 없다', async () => {
    await expect(as(f.db, null).query(`select public.process_forfeits()`)).rejects.toThrow(
      /permission denied/,
    )
    await expect(as(f.db, f.teams.A.captainUser).query(`select public.process_forfeits()`)).rejects.toThrow(
      /permission denied/,
    )
  })
})

describe('로그인 사용자', () => {
  it('자기 프로필만 보이고 관리자 기능은 거부된다', async () => {
    const me = f.userOf.get(anyPlayer())!
    const u = as(f.db, me)
    const profiles = await u.query<{ id: string }>(`select id from public.profiles`)
    expect(profiles.map((p) => p.id)).toEqual([me])
    for (const [fn, args] of [
      ['admin_add_players', { p_names: ['x'] }],
      ['admin_set_schedule_unlock', { p_schedule_id: f.schedules[0]!.id, p_unlocked: true }],
      ['admin_set_admin', { p_profile_id: me, p_is_admin: true }],
      ['admin_update_forfeit_settings', { p_season_id: f.seasonId, p_points: 1, p_score: 1, p_conceded: 1 }],
      ['admin_finalize_game', { p_game_id: (await f.games(1))[0]!.id }],
    ] as const) {
      await expect(u.rpc(fn, args), fn).rejects.toThrow(/FORBIDDEN/)
    }
  })

  it('관리자라도 테이블을 직접 쓸 수는 없다(쓰기는 RPC 경유)', async () => {
    await expect(as(f.db, f.adminId).query(`update public.seasons set forfeit_conceded = 1`)).rejects.toThrow(
      /permission denied/,
    )
  })

  it('관리자는 모든 프로필과 변경 이력을 본다', async () => {
    const admin = as(f.db, f.adminId)
    expect((await admin.query(`select * from public.profiles`)).length).toBe(41)
    expect((await admin.query(`select * from public.change_log`)).length).toBeGreaterThan(0)
  })
})

describe('주장 제출서', () => {
  // 1번째 일정 2027-03-13(토): 작성 기간 03-08(월) 00:00 ~ 03-11(목) 24:00 KST
  const payloadFor = async (slot: 'A' | 'B' | 'C' | 'D', complete = true) => {
    const games = await f.games(1)
    const team = f.teams[slot]
    const mine = games.filter((g) => g.black_team_id === team.id || g.white_team_id === team.id)
    const rot = buildDayRotation(
      team.players,
      mine.map((g) => ({ quarters: g.quarters })),
    )
    const rec = games.find((g) => g.record_team_id === team.id)!
    const ref = games.find((g) => g.referee_team_id === team.id)!
    return {
      attendees: team.players,
      games: mine.map((g, i) => ({
        game_id: g.id,
        entries: rot[i]!.entries,
        lineups: complete ? rot[i]!.quarterLineups.map((p, q) => ({ quarter: q + 1, player_ids: p })) : [],
      })),
      record_assignments: complete
        ? [
            { game_id: rec.id, player_id: team.players[9], role: 'scoreboard' },
            { game_id: rec.id, player_id: team.players[1], role: 'scoresheet' },
            { game_id: rec.id, player_id: team.players[2], role: 'scoresheet' },
          ]
        : [],
      referee_assignments: complete
        ? [3, 4, 5].map((i) => ({ game_id: ref.id, player_id: team.players[i] }))
        : [],
    }
  }
  const save = async (user: string, slot: 'A' | 'B' | 'C' | 'D', submit = true, complete = true) =>
    as(f.db, user).rpc('save_submission', {
      p_schedule_id: f.schedules[0]!.id,
      p_team_id: f.teams[slot].id,
      p_payload: await payloadFor(slot, complete),
      p_submit: submit,
    })

  it('작성 기간 전에는 저장할 수 없다', async () => {
    await setNow(f.db, '2027-03-07T23:59:00+09:00')
    await expect(save(f.teams.A.captainUser, 'A')).rejects.toThrow(/SUBMISSION_LOCKED/)
  })

  it('작성 기간 중 자기 팀은 저장·제출할 수 있다', async () => {
    await setNow(f.db, '2027-03-08T00:00:00+09:00')
    await save(f.teams.A.captainUser, 'A', false, false)
    await save(f.teams.A.captainUser, 'A')
    const s = await f.db.query<{ status: string }>(
      `select status from public.submissions where team_id = $1`,
      [f.teams.A.id],
    )
    expect(s.rows[0]!.status).toBe('submitted')
  })

  it('다른 팀 제출서는 쓸 수 없다', async () => {
    await setNow(f.db, '2027-03-09T12:00:00+09:00')
    await expect(save(f.teams.A.captainUser, 'B')).rejects.toThrow(/FORBIDDEN/)
    await expect(save(f.userOf.get(f.teams.A.players[5]!)!, 'A')).rejects.toThrow(/FORBIDDEN/)
  })

  it('제출은 완결성 검사를 한다 (엔트리 5명 이상, 쿼터별 5명, 담당자 수)', async () => {
    await setNow(f.db, '2027-03-09T12:00:00+09:00')
    await expect(save(f.teams.B.captainUser, 'B', true, false)).rejects.toThrow(/INCOMPLETE/)
  })

  it('엔트리는 참석자 중에서만, 담당은 우리 팀 담당 경기에만', async () => {
    await setNow(f.db, '2027-03-09T12:00:00+09:00')
    const p = await payloadFor('C')
    p.attendees = p.attendees.slice(0, 8)
    await expect(
      as(f.db, f.teams.C.captainUser).rpc('save_submission', {
        p_schedule_id: f.schedules[0]!.id,
        p_team_id: f.teams.C.id,
        p_payload: p,
        p_submit: false,
      }),
    ).rejects.toThrow(/참석자/)
    const q = await payloadFor('C')
    const notMine = (await f.games(1)).find((g) => g.record_team_id !== f.teams.C.id)!
    q.record_assignments[0]!.game_id = notMine.id
    await expect(
      as(f.db, f.teams.C.captainUser).rpc('save_submission', {
        p_schedule_id: f.schedules[0]!.id,
        p_team_id: f.teams.C.id,
        p_payload: q,
        p_submit: false,
      }),
    ).rejects.toThrow(/기록 담당/)
  })

  it('마감(목 24:00) 후 주장은 수정할 수 없고, 관리자가 그 일정을 열면 가능하다', async () => {
    await setNow(f.db, '2027-03-12T00:00:00+09:00')
    await expect(save(f.teams.A.captainUser, 'A')).rejects.toThrow(/SUBMISSION_LOCKED/)
    await as(f.db, f.adminId).rpc('admin_set_schedule_unlock', {
      p_schedule_id: f.schedules[0]!.id,
      p_unlocked: true,
    })
    await save(f.teams.A.captainUser, 'A')
    // 다른 일정은 여전히 잠김 (2번째 일정은 작성 기간 전)
    await expect(
      as(f.db, f.teams.A.captainUser).rpc('save_submission', {
        p_schedule_id: f.schedules[1]!.id,
        p_team_id: f.teams.A.id,
        p_payload: { attendees: [] },
        p_submit: false,
      }),
    ).rejects.toThrow(/SUBMISSION_LOCKED/)
    await as(f.db, f.adminId).rpc('admin_set_schedule_unlock', {
      p_schedule_id: f.schedules[0]!.id,
      p_unlocked: false,
    })
    await expect(save(f.teams.A.captainUser, 'A')).rejects.toThrow(/SUBMISSION_LOCKED/)
  })

  it('관리자는 언제든 대리 제출할 수 있고 변경 이력이 남는다', async () => {
    await setNow(f.db, '2027-03-12T09:00:00+09:00')
    await save(f.adminId, 'D')
    const log = await f.db.query<{ action: string; changed_by: string }>(
      `select action, changed_by from public.change_log where target_table = 'submissions' order by id desc limit 1`,
    )
    expect(log.rows[0]).toEqual({ action: 'admin_save', changed_by: f.adminId })
  })

  it('승점 2배 표시는 경기별 엔트리 수로 판단한다', async () => {
    // A: 엔트리 10명 → 두 경기 모두 9명 이상
    const counts = await f.db.query<{ game_no: number; n: number }>(
      `select g.game_no, count(*)::int n from public.entries e join public.games g on g.id = e.game_id
       where e.team_id = $1 group by g.game_no order by 1`,
      [f.teams.A.id],
    )
    expect(counts.rows.every((r) => r.n >= 9)).toBe(true)
  })

  it('경기 당일까지 미제출 팀의 경기는 몰수 처리된다 (B·C 미제출, A·D 제출)', async () => {
    const n = await f.db.query<{ n: number }>(`select public.process_forfeits('2027-03-13') as n`)
    const games = await f.games(1)
    // 1경기 A vs B: B 몰수 / 2경기 C vs D: C 몰수 / 3경기 C vs B: 둘 다 몰수 / 4경기 A vs D: 정상
    expect(n.rows[0]!.n).toBe(3)
    expect(games.map((g) => g.status)).toEqual(['forfeit', 'forfeit', 'forfeit', 'scheduled'])
    const both = await f.db.query(`select black_forfeit, white_forfeit from public.games where id = $1`, [
      games[2]!.id,
    ])
    expect(both.rows[0]).toEqual({ black_forfeit: true, white_forfeit: true })
  })

  it('시즌이 끝나면 주장 권한도 끝난다', async () => {
    await f.db.query(`update public.seasons set status = 'completed' where id = $1`, [f.seasonId])
    await as(f.db, f.adminId).rpc('admin_set_schedule_unlock', {
      p_schedule_id: f.schedules[0]!.id,
      p_unlocked: true,
    })
    await expect(save(f.teams.A.captainUser, 'A')).rejects.toThrow(/FORBIDDEN/)
    await f.db.query(`update public.seasons set status = 'active' where id = $1`, [f.seasonId])
  })
})

describe('선수단·드래프트 규칙', () => {
  it('같은 이름은 등록되지 않고 중복 목록으로 돌려준다', async () => {
    const r = await as(f.db, f.adminId).rpc<{ added: string[]; duplicates: string[] }>('admin_add_players', {
      p_names: ['선수01', ' 신규A ', '신규A', '신규B', ''],
    })
    expect(r).toEqual({ added: ['신규A', '신규B'], duplicates: ['선수01', '신규A'] })
  })

  it('한 선수를 두 팀에 뽑을 수 없다', async () => {
    const t = f.teams
    await expect(
      as(f.db, f.adminId).rpc('admin_save_draft', {
        p_season_id: f.seasonId,
        p_picks: [
          ...(['A', 'B', 'C', 'D'] as const).map((s) => ({ team_id: t[s].id, player_id: t[s].players[0] })),
          { team_id: t.A.id, player_id: t.B.players[1] },
          { team_id: t.C.id, player_id: t.B.players[1] },
        ],
      }),
    ).rejects.toThrow(/DUPLICATE_PICK/)
  })

  it('한 계정에는 선수 한 명만 연결된다', async () => {
    const u = f.userOf.get(f.teams.A.players[4]!)!
    await expect(
      as(f.db, f.adminId).rpc('admin_link_profile', { p_profile_id: u, p_player_id: f.teams.A.players[5] }),
    ).rejects.toThrow(/이미 다른 계정/)
  })
})
