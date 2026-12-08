import { as, createDb, createUser, setNow, type Db } from './harness'
import { buildSeasonSchedule } from '@/domain/schedule'

export interface Fixture {
  db: Db
  adminId: string
  seasonId: string
  teams: Record<'A' | 'B' | 'C' | 'D', { id: string; players: string[]; captainUser: string }>
  /** 일정 seq → id */
  schedules: { id: string; seq: number; game_date: string }[]
  games(scheduleSeq: number): Promise<GameRow[]>
  /** 선수 ID → 로그인 사용자 ID */
  userOf: Map<string, string>
}

export interface GameRow {
  id: string
  game_no: number
  quarters: number
  kind: string
  black_team_id: string
  white_team_id: string
  record_team_id: string
  referee_team_id: string
  status: string
}

// 2027 상반기: 첫 일정 2027-03-13(토)
export const DATES = [
  '2027-03-13',
  '2027-03-27',
  '2027-04-10',
  '2027-04-24',
  '2027-05-08',
  '2027-05-22',
  '2027-06-05',
  '2027-06-19',
  '2027-07-03',
  '2027-07-17',
]

export async function setupSeason(opts: { playersPerTeam?: number } = {}): Promise<Fixture> {
  const db = await createDb()
  const n = opts.playersPerTeam ?? 10
  const adminId = await createUser(db, { name: '관리자', admin: true })
  const admin = as(db, adminId)
  const names = Array.from({ length: n * 4 }, (_, i) => `선수${String(i + 1).padStart(2, '0')}`)
  await admin.rpc('admin_add_players', { p_names: names })
  const rows = await db.query<{ id: string; name: string }>(
    `select id, name from public.players order by name`,
  )
  const ids = rows.rows.map((r) => r.id)
  const userOf = new Map<string, string>()
  for (const pid of ids) userOf.set(pid, await createUser(db, { playerId: pid }))

  const slots = ['A', 'B', 'C', 'D'] as const
  const byTeam = slots.map((_, t) => ids.slice(t * n, t * n + n))
  const seasonId = await admin.rpc<string>('admin_create_season', {
    p_name: '2027년 상반기 리그',
    p_team_names: ['A', 'B', 'C', 'D'],
    p_captain_ids: byTeam.map((p) => p[0]),
  })
  const teamRows = (
    await db.query<{ id: string; slot: string }>(
      `select id, slot from public.teams where season_id = $1 order by slot`,
      [seasonId],
    )
  ).rows
  await admin.rpc('admin_save_draft', {
    p_season_id: seasonId,
    p_picks: teamRows.flatMap((t, i) => byTeam[i]!.map((pid) => ({ team_id: t.id, player_id: pid }))),
  })
  await admin.rpc('admin_create_schedules', { p_season_id: seasonId, p_items: buildSeasonSchedule(DATES) })
  const schedules = (
    await db.query<{ id: string; seq: number; game_date: string }>(
      `select id, seq, game_date::text from public.schedules where season_id = $1 order by seq`,
      [seasonId],
    )
  ).rows
  const teams = Object.fromEntries(
    teamRows.map((t, i) => [
      t.slot,
      { id: t.id, players: byTeam[i]!, captainUser: userOf.get(byTeam[i]![0]!)! },
    ]),
  ) as Fixture['teams']

  return {
    db,
    adminId,
    seasonId,
    teams,
    schedules,
    userOf,
    games: async (seq) =>
      (
        await db.query<GameRow>(
          `select g.* from public.games g join public.schedules s on s.id = g.schedule_id
           where s.season_id = $1 and s.seq = $2 order by g.game_no`,
          [seasonId, seq],
        )
      ).rows,
  }
}

export function teamSlotOf(f: Fixture, teamId: string): 'A' | 'B' | 'C' | 'D' {
  return (Object.keys(f.teams) as ('A' | 'B' | 'C' | 'D')[]).find((s) => f.teams[s].id === teamId)!
}

/** 관리자 권한으로 이벤트를 직접 넣는다 (계산 테스트용) */
export async function addPoints(
  f: Fixture,
  gameId: string,
  teamId: string,
  playerId: string,
  stat: string,
  count: number,
  quarter = 1,
) {
  for (let i = 0; i < count; i++) {
    await f.db.query(
      `insert into public.stat_events (id, game_id, team_id, player_id, stat, delta, quarter, device_id, device_seq)
       values (gen_random_uuid(), $1, $2, $3, $4, 1, $5, 'fixture', nextval('fixture_seq'))`,
      [gameId, teamId, playerId, stat, quarter],
    )
  }
}

export async function ensureFixtureSeq(db: Db) {
  await db.exec(`create sequence if not exists public.fixture_seq`)
}

export { as, setNow }
