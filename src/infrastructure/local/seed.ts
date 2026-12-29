/**
 * 예시 시즌 데이터 (로컬 모드·테스트·seed.sql 생성 공용).
 * - 선수 40명, 4팀 × 10명, 정규 9회 + 플레이오프 1회
 * - 지난 일정 8회는 확정된 기록(동점·연장·무승부·몰수·승점 2배 사례 포함)
 * - 9번째 일정은 "오늘" — 제출서 완료, 기록 대기 상태라 바로 기록지를 시험할 수 있다
 * 운영 DB에는 사용하지 않는다.
 */
import { callRpc, withActor, type TransactionalDb } from './pgliteDb'
import { buildSeasonSchedule } from '@/domain/schedule'
import { buildDayRotation } from '@/domain/rotation'
import { STAT_TYPES, type StatType, statPoints } from '@/domain/stats'
import { leagueToday } from '@/domain/deadline'

const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임']
const GIVEN = [
  '민준',
  '서준',
  '도윤',
  '예준',
  '시우',
  '하준',
  '주원',
  '지호',
  '지후',
  '준우',
  '현우',
  '건우',
  '우진',
  '선우',
]

export const SEED_ADMIN_ID = '00000000-0000-4000-8000-000000000001'

/** 결정적 의사 난수 (시드 고정) */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10)
}

export interface SeedResult {
  seasonId: string
  adminId: string
  today: string
  todayScheduleId: string
}

interface TeamRow {
  id: string
  slot: string
  name: string
  captain_player_id: string
}
interface GameRow {
  id: string
  schedule_id: string
  game_no: number
  quarters: number
  black_team_id: string
  white_team_id: string
  record_team_id: string
  referee_team_id: string
}

export async function seedExampleSeason(
  db: TransactionalDb,
  opts: { today?: string } = {},
): Promise<SeedResult> {
  const today = opts.today ?? leagueToday()
  const rand = rng(20261208)
  const admin = (fn: string, args: Record<string, unknown>) =>
    withActor(db, { userId: SEED_ADMIN_ID }, (tx) => callRpc(tx, fn, args))

  // 관리자 계정
  await db.query(`insert into auth.users (id, raw_user_meta_data) values ($1, $2) on conflict do nothing`, [
    SEED_ADMIN_ID,
    JSON.stringify({ name: '리그 운영자' }),
  ])
  await db.query(`update public.profiles set is_admin = true where id = $1`, [SEED_ADMIN_ID])

  // 선수단 40명
  const names: string[] = []
  for (let i = 0; names.length < 40; i++) {
    const n = `${SURNAMES[i % SURNAMES.length]}${GIVEN[Math.floor(i / SURNAMES.length) % GIVEN.length]}`
    if (!names.includes(n)) names.push(n)
  }
  await admin('admin_add_players', { p_names: names })
  const players = (
    await db.query<{ id: string; name: string }>(`select id, name from public.players order by name`)
  ).rows
  const byName = new Map(players.map((p) => [p.name, p.id]))
  // 등번호
  for (const [i, n] of names.entries()) {
    await db.query(`update public.players set jersey_number = $2 where id = $1`, [
      byName.get(n),
      String((i % 30) + 1),
    ])
  }

  // 선수마다 로그인 계정(개발용). id는 선수 순번으로 고정
  for (const [i, n] of names.entries()) {
    const uid = `00000000-0000-4000-8000-${String(1000 + i).padStart(12, '0')}`
    await db.query(`insert into auth.users (id, raw_user_meta_data) values ($1, $2) on conflict do nothing`, [
      uid,
      JSON.stringify({ name: n }),
    ])
    await db.query(`update public.profiles set player_id = $2 where id = $1`, [uid, byName.get(n)])
  }

  // 리그 생성: 드래프트 순서대로 10명씩
  const teamPlayers = [0, 1, 2, 3].map((t) => names.filter((_, i) => i % 4 === t).map((n) => byName.get(n)!))
  const seasonId = (await admin('admin_create_season', {
    p_name: '2026년 하반기 리그 (예시)',
    p_team_names: ['A팀', 'B팀', 'C팀', 'D팀'],
    p_captain_ids: teamPlayers.map((tp) => tp[0]),
  })) as string
  const teams = (
    await db.query<TeamRow>(
      `select id, slot, name, captain_player_id from public.teams where season_id = $1 order by slot`,
      [seasonId],
    )
  ).rows
  await admin('admin_save_draft', {
    p_season_id: seasonId,
    p_picks: teams.flatMap((t, ti) => teamPlayers[ti]!.map((pid) => ({ team_id: t.id, player_id: pid }))),
  })

  // 일정: 8회 지난 일정(격주), 오늘, 2주 뒤 플레이오프
  const dates = [
    ...Array.from({ length: 8 }, (_, k) => addDays(today, -14 * (8 - k))),
    today,
    addDays(today, 14),
  ]
  await admin('admin_create_schedules', {
    p_season_id: seasonId,
    p_items: buildSeasonSchedule(dates, 18, '마드비 체육관'),
  })
  const schedules = (
    await db.query<{ id: string; seq: number; game_date: string; kind: string }>(
      `select id, seq, game_date::text, kind from public.schedules where season_id = $1 order by seq`,
      [seasonId],
    )
  ).rows

  let deviceSeq = 0
  const playedSchedules = schedules.filter((s) => s.kind === 'regular' && s.game_date < today)
  const todaySchedule = schedules.find((s) => s.game_date === today)!

  for (const sc of [...playedSchedules, todaySchedule]) {
    const games = (
      await db.query<GameRow>(`select * from public.games where schedule_id = $1 order by game_no`, [sc.id])
    ).rows
    // 제출 시점은 작성 기간 안으로 고정 (관리자 대리 제출이라 기간 제한은 없지만 기록상 자연스럽게)
    for (const [ti, team] of teams.entries()) {
      // 5번째 일정: D팀 미제출 → 몰수 사례
      if (sc.seq === 5 && team.slot === 'D') continue
      const roster = teamPlayers[ti]!
      // 3번째 일정 A팀은 전원 참석(엔트리 10명 → 승점 2배), 그 외에는 1~3명 불참
      const absent = sc.seq === 3 && team.slot === 'A' ? 0 : 1 + Math.floor(rand() * 3)
      const attendees = roster.filter((_, i) => i === 0 || i > absent)
      // 2번째 일정 B팀: 엔트리 9명이었다가 두 번째 경기에 1명 조퇴 → 첫 경기만 2배
      const myGames = games.filter((g) => g.black_team_id === team.id || g.white_team_id === team.id)
      const att = sc.seq === 2 && team.slot === 'B' ? roster.slice(0, 9) : attendees
      const base = att
      const excludedSecond = sc.seq === 2 && team.slot === 'B' ? [att[att.length - 1]!] : []
      const rotation = buildDayRotation(
        base,
        myGames.map((g, i) => ({ quarters: g.quarters, excluded: i === 1 ? excludedSecond : [] })),
      )
      const recordGame = games.find((g) => g.record_team_id === team.id)!
      const refGame = games.find((g) => g.referee_team_id === team.id)!
      await admin('save_submission', {
        p_schedule_id: sc.id,
        p_team_id: team.id,
        p_submit: true,
        p_payload: {
          attendees: att,
          games: myGames.map((g, i) => ({
            game_id: g.id,
            entries: rotation[i]!.entries,
            lineups: rotation[i]!.quarterLineups.map((pl, q) => ({ quarter: q + 1, player_ids: pl })),
          })),
          record_assignments: [
            { game_id: recordGame.id, player_id: att[att.length - 1], role: 'scoreboard' },
            { game_id: recordGame.id, player_id: att[1], role: 'scoresheet' },
            { game_id: recordGame.id, player_id: att[2], role: 'scoresheet' },
          ],
          referee_assignments: [3, 4, 5].map((i) => ({ game_id: refGame.id, player_id: att[i] })),
        },
      })
    }

    if (sc.game_date >= today) continue

    // 미제출 몰수 처리 (경기 당일 예약 작업과 같은 함수)
    await db.query(`select public.process_forfeits($1::date)`, [sc.game_date])

    for (const g of games) {
      const status = (
        await db.query<{ status: string }>(`select status from public.games where id = $1`, [g.id])
      ).rows[0]!
      if (status.status === 'forfeit') continue
      const lineups = (
        await db.query<{ team_id: string; quarter: number; player_id: string }>(
          `select team_id, quarter, player_id from public.quarter_lineups where game_id = $1`,
          [g.id],
        )
      ).rows
      const score = new Map<string, number>([
        [g.black_team_id, 0],
        [g.white_team_id, 0],
      ])
      // 이벤트는 모아서 경기당 한 번에 넣는다
      const batch: {
        id: string
        team_id: string
        player_id: string
        stat: StatType
        quarter: number
        seq: number
      }[] = []
      const insertEvent = async (teamId: string, playerId: string, stat: StatType, quarter: number) => {
        deviceSeq++
        batch.push({
          id: crypto.randomUUID(),
          team_id: teamId,
          player_id: playerId,
          stat,
          quarter,
          seq: deviceSeq,
        })
        score.set(teamId, score.get(teamId)! + statPoints(stat))
      }
      for (let q = 1; q <= g.quarters; q++) {
        for (const teamId of [g.black_team_id, g.white_team_id]) {
          const onCourt = lineups
            .filter((l) => l.team_id === teamId && l.quarter === q)
            .map((l) => l.player_id)
          const n = 10 + Math.floor(rand() * 8)
          for (let k = 0; k < n; k++) {
            const stat = STAT_TYPES[Math.floor(rand() * STAT_TYPES.length)]!
            await insertEvent(teamId, onCourt[Math.floor(rand() * onCourt.length)]!, stat, q)
          }
        }
      }
      const last = g.quarters
      const scorer = (teamId: string) =>
        lineups.find((l) => l.team_id === teamId && l.quarter === last)!.player_id
      const equalize = async (q: number) => {
        let diff = score.get(g.black_team_id)! - score.get(g.white_team_id)!
        while (diff !== 0) {
          const trailing = diff > 0 ? g.white_team_id : g.black_team_id
          await insertEvent(trailing, scorer(trailing), Math.abs(diff) >= 2 ? 'fg2' : 'ft', q)
          diff = score.get(g.black_team_id)! - score.get(g.white_team_id)!
        }
      }
      // 사례: 4번째 일정 3경기 = 연장까지 동점(무승부), 6번째 일정 1경기 = 연장 승부
      const isDraw = sc.seq === 4 && g.game_no === 3
      const isOtWin = sc.seq === 6 && g.game_no === 1
      const tiedRegulation = score.get(g.black_team_id) === score.get(g.white_team_id)
      if (isDraw || isOtWin || tiedRegulation) {
        await equalize(last)
        await db.query(`update public.games set overtime_count = 1 where id = $1`, [g.id])
        const ot = g.quarters + 1
        if (isDraw) {
          await insertEvent(g.black_team_id, scorer(g.black_team_id), 'fg2', ot)
          await insertEvent(g.white_team_id, scorer(g.white_team_id), 'fg2', ot)
        } else {
          await insertEvent(g.black_team_id, scorer(g.black_team_id), 'fg3', ot)
        }
      }
      await db.query(
        `insert into public.stat_events (id, game_id, team_id, player_id, stat, delta, quarter, recorder_user_id, device_id, device_seq, created_at)
         select (x->>'id')::uuid, $1, (x->>'team_id')::uuid, (x->>'player_id')::uuid, x->>'stat', 1, (x->>'quarter')::smallint, $2,
                'seed', (x->>'seq')::int, ($3::date + time '10:00') at time zone 'Asia/Seoul' + make_interval(secs => (x->>'seq')::int)
         from jsonb_array_elements($4::jsonb) x`,
        [g.id, SEED_ADMIN_ID, sc.game_date, JSON.stringify(batch)],
      )
      await db.query(`update public.games set status = 'live', started_at = now() where id = $1`, [g.id])
      await admin('admin_finalize_game', { p_game_id: g.id })
    }
  }

  return { seasonId, adminId: SEED_ADMIN_ID, today, todayScheduleId: todaySchedule.id }
}
