/** 조회 계층: 화면은 이 훅만 사용한다(테이블·뷰 이름을 화면에 흩뿌리지 않는다). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useBackend } from '@/app/BackendContext'
import { useAuth } from '@/app/AuthContext'
import type { Backend } from '@/infrastructure/backend'
import { leagueToday } from '@/domain/deadline'
import type {
  Attendee,
  DraftPick,
  Entry,
  Game,
  GameScore,
  Player,
  PlayerGameStat,
  PlayerSeasonStat,
  Profile,
  QuarterLineup,
  RecordAssignment,
  RefereeAssignment,
  Schedule,
  Season,
  Standing,
  Submission,
  Team,
  TeamGameResult,
  GameSide,
} from './types'

const eq = (col: string, value: unknown) => ({ col, op: 'eq' as const, value })
const inList = (col: string, value: unknown[]) => ({ col, op: 'in' as const, value })

// ── 시즌 ────────────────────────────────────────────────────────
export function pickCurrentSeason(seasons: Season[]): Season | null {
  const active = seasons.filter((s) => s.status === 'active')
  if (active.length)
    return [...active].sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? ''))[0]!
  return seasons[0] ?? null
}

export function useSeasons() {
  const backend = useBackend()
  return useQuery({
    queryKey: ['seasons'],
    queryFn: () => backend.select<Season>('seasons', { order: [{ col: 'created_at', ascending: false }] }),
  })
}

export function useCurrentSeason() {
  const q = useSeasons()
  return { ...q, data: q.data ? pickCurrentSeason(q.data) : undefined }
}

export interface SeasonBundle {
  season: Season
  teams: Team[]
  teamById: Map<string, Team>
  schedules: Schedule[]
  games: Game[]
  scores: Map<string, GameScore>
  standings: Standing[]
  sides: GameSide[]
}

export async function fetchSeasonBundle(backend: Backend, seasonId: string): Promise<SeasonBundle> {
  const [seasons, teams, schedules, standings] = await Promise.all([
    backend.select<Season>('seasons', { filters: [eq('id', seasonId)] }),
    backend.select<Team>('teams', { filters: [eq('season_id', seasonId)], order: [{ col: 'slot' }] }),
    backend.select<Schedule>('schedules', { filters: [eq('season_id', seasonId)], order: [{ col: 'seq' }] }),
    backend.select<Standing>('standings', {
      filters: [eq('season_id', seasonId)],
      order: [{ col: 'rank' }, { col: 'slot' }],
    }),
  ])
  const scheduleIds = schedules.map((s) => s.id)
  const games = scheduleIds.length
    ? await backend.select<Game>('games', {
        filters: [inList('schedule_id', scheduleIds)],
        order: [{ col: 'game_no' }],
      })
    : []
  const gameIds = games.map((g) => g.id)
  const [scores, sides] = gameIds.length
    ? await Promise.all([
        backend.select<GameScore>('game_scores', { filters: [inList('game_id', gameIds)] }),
        backend.select<GameSide>('game_sides', { filters: [inList('game_id', gameIds)] }),
      ])
    : [[], []]
  if (!seasons[0]) throw new Error('리그를 찾을 수 없습니다')
  return {
    season: seasons[0],
    teams,
    teamById: new Map(teams.map((t) => [t.id, t])),
    schedules,
    games,
    scores: new Map(scores.map((s) => [s.game_id, s])),
    standings,
    sides,
  }
}

export function useSeasonBundle(seasonId: string | undefined) {
  const backend = useBackend()
  return useQuery({
    queryKey: ['season', seasonId],
    queryFn: () => fetchSeasonBundle(backend, seasonId!),
    enabled: !!seasonId,
    refetchInterval: 60_000,
  })
}

// ── 선수 ────────────────────────────────────────────────────────
export function usePlayers() {
  const backend = useBackend()
  return useQuery({
    queryKey: ['players'],
    queryFn: () => backend.select<Player>('players', { order: [{ col: 'name' }] }),
  })
}

export function usePlayerSeasonStats(seasonId: string | undefined) {
  const backend = useBackend()
  return useQuery({
    queryKey: ['player-season-stats', seasonId],
    queryFn: () =>
      backend.select<PlayerSeasonStat>('player_season_stats', { filters: [eq('season_id', seasonId)] }),
    enabled: !!seasonId,
  })
}

export function useDraftPicks(seasonId: string | undefined) {
  const backend = useBackend()
  return useQuery({
    queryKey: ['draft', seasonId],
    queryFn: () =>
      backend.select<DraftPick>('draft_picks', {
        filters: [eq('season_id', seasonId)],
        order: [{ col: 'pick_order' }],
      }),
    enabled: !!seasonId,
  })
}

export function useProfiles(enabled = true) {
  const backend = useBackend()
  return useQuery({
    queryKey: ['profiles'],
    queryFn: () => backend.select<Profile>('profiles', { order: [{ col: 'created_at', ascending: false }] }),
    enabled,
  })
}

// ── 일정 상세(제출서·경기 룸 공용) ─────────────────────────────
export interface ScheduleDetail {
  schedule: Schedule
  games: Game[]
  submissions: Submission[]
  attendees: Attendee[]
  entries: Entry[]
  lineups: QuarterLineup[]
  recordAssignments: RecordAssignment[]
  refereeAssignments: RefereeAssignment[]
}

export async function fetchScheduleDetail(backend: Backend, scheduleId: string): Promise<ScheduleDetail> {
  const [schedules, games, submissions] = await Promise.all([
    backend.select<Schedule>('schedules', { filters: [eq('id', scheduleId)] }),
    backend.select<Game>('games', { filters: [eq('schedule_id', scheduleId)], order: [{ col: 'game_no' }] }),
    backend.select<Submission>('submissions', { filters: [eq('schedule_id', scheduleId)] }),
  ])
  if (!schedules[0]) throw new Error('일정을 찾을 수 없습니다')
  const gameIds = games.map((g) => g.id)
  const subIds = submissions.map((s) => s.id)
  const [attendees, entries, lineups, recordAssignments, refereeAssignments] = await Promise.all([
    subIds.length
      ? backend.select<Attendee>('attendees', { filters: [inList('submission_id', subIds)] })
      : [],
    gameIds.length
      ? backend.select<Entry>('entries', {
          filters: [inList('game_id', gameIds)],
          order: [{ col: 'entry_no' }],
        })
      : [],
    gameIds.length
      ? backend.select<QuarterLineup>('quarter_lineups', { filters: [inList('game_id', gameIds)] })
      : [],
    gameIds.length
      ? backend.select<RecordAssignment>('record_assignments', { filters: [inList('game_id', gameIds)] })
      : [],
    gameIds.length
      ? backend.select<RefereeAssignment>('referee_assignments', { filters: [inList('game_id', gameIds)] })
      : [],
  ])
  return {
    schedule: schedules[0],
    games,
    submissions,
    attendees,
    entries,
    lineups,
    recordAssignments,
    refereeAssignments,
  }
}

export function useScheduleDetail(scheduleId: string | undefined) {
  const backend = useBackend()
  return useQuery({
    queryKey: ['schedule-detail', scheduleId],
    queryFn: () => fetchScheduleDetail(backend, scheduleId!),
    enabled: !!scheduleId,
  })
}

export function useGame(gameId: string | undefined) {
  const backend = useBackend()
  return useQuery({
    queryKey: ['game', gameId],
    queryFn: async () => {
      const rows = await backend.select<Game>('games', { filters: [eq('id', gameId)] })
      if (!rows[0]) throw new Error('경기를 찾을 수 없습니다')
      return rows[0]
    },
    enabled: !!gameId,
  })
}

export function useGameStats(gameId: string | undefined) {
  const backend = useBackend()
  return useQuery({
    queryKey: ['game-stats', gameId],
    queryFn: async () => {
      const [players, results] = await Promise.all([
        backend.select<PlayerGameStat>('player_game_stats', { filters: [eq('game_id', gameId)] }),
        backend.select<TeamGameResult>('team_game_results', { filters: [eq('game_id', gameId)] }),
      ])
      return { players, results }
    },
    enabled: !!gameId,
  })
}

export function useTeamResults(seasonId: string | undefined) {
  const backend = useBackend()
  return useQuery({
    queryKey: ['team-results', seasonId],
    queryFn: () =>
      backend.select<TeamGameResult>('team_game_results', { filters: [eq('season_id', seasonId)] }),
    enabled: !!seasonId,
  })
}

// ── 내 역할 ─────────────────────────────────────────────────────
export interface MyRoles {
  playerId: string | null
  captainTeams: Team[]
  /** 오늘 내가 기록지 담당인 경기 ID */
  recorderGameIds: string[]
}

export function useMyRoles(bundle: SeasonBundle | undefined): MyRoles {
  const { profile } = useAuth()
  const backend = useBackend()
  const playerId = profile?.player_id ?? null
  const today = leagueToday()
  const todayGameIds = bundle
    ? bundle.games
        .filter((g) => bundle.schedules.find((s) => s.id === g.schedule_id)?.game_date === today)
        .map((g) => g.id)
    : []
  const rec = useQuery({
    queryKey: ['my-record-assignments', playerId, todayGameIds.join(',')],
    queryFn: () =>
      backend.select<RecordAssignment>('record_assignments', {
        filters: [eq('player_id', playerId), eq('role', 'scoresheet'), inList('game_id', todayGameIds)],
      }),
    enabled: !!playerId && todayGameIds.length > 0,
  })
  return {
    playerId,
    captainTeams:
      bundle && playerId && bundle.season.status === 'active'
        ? bundle.teams.filter((t) => t.captain_player_id === playerId)
        : [],
    recorderGameIds: rec.data?.map((r) => r.game_id) ?? [],
  }
}

// ── 쓰기 ────────────────────────────────────────────────────────
/** RPC 호출 후 관련 화면 데이터를 모두 다시 받는다 */
export function useRpc<TArgs extends Record<string, unknown>, TResult = unknown>(fn: string) {
  const backend = useBackend()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (args: TArgs) => backend.rpc<TResult>(fn, args),
    onSuccess: () => queryClient.invalidateQueries(),
  })
}
