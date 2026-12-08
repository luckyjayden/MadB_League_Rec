import type { StatType } from '@/domain/stats'

export type Side = 'black' | 'white'
export type GameStatus = 'scheduled' | 'live' | 'finalized' | 'forfeit'
export type GameKind = 'regular' | 'semifinal' | 'final'

export interface Player {
  id: string
  name: string
  jersey_number: string | null
  position: string | null
}

export interface Profile {
  id: string
  display_name: string | null
  phone: string | null
  is_admin: boolean
  player_id: string | null
}

export interface Season {
  id: string
  name: string
  start_date: string | null
  end_date: string | null
  rounds: number
  games_per_team: number
  status: 'setup' | 'active' | 'completed'
  champion_team_id: string | null
  forfeit_points: number
  forfeit_score: number
  forfeit_conceded: number
  timezone: string
  created_at: string
}

export interface Team {
  id: string
  season_id: string
  slot: 'A' | 'B' | 'C' | 'D'
  name: string
  captain_player_id: string | null
}

export interface DraftPick {
  id: string
  season_id: string
  team_id: string
  pick_order: number
  player_id: string
}

export interface Schedule {
  id: string
  season_id: string
  kind: 'regular' | 'playoff'
  round: number | null
  day_index: number | null
  seq: number
  game_date: string
  venue: string | null
  submission_opens_at: string
  submission_deadline_at: string
  edit_unlocked: boolean
}

export interface Game {
  id: string
  schedule_id: string
  game_no: number
  kind: GameKind
  quarters: number
  black_team_id: string | null
  white_team_id: string | null
  record_team_id: string | null
  referee_team_id: string | null
  status: GameStatus
  overtime_count: number
  shootout_winner_team_id: string | null
  black_forfeit: boolean
  white_forfeit: boolean
  started_at: string | null
  finalized_at: string | null
}

export interface GameScore {
  game_id: string
  black_score: number
  white_score: number
}

export interface GameSide {
  game_id: string
  side: Side
  recorder_user_id: string
  recorder_player_id: string | null
  current_quarter: number
  on_court: string[]
  claimed_at: string
  finished_at: string | null
}

export interface ServerStatEvent {
  id: string
  game_id: string
  team_id: string
  player_id: string
  stat: StatType
  delta: number
  quarter: number
  device_id: string
  device_seq: number
  undo_of: string | null
  created_at?: string
  recorder_user_id?: string | null
}

export interface GameSnapshot {
  game: Game
  sides: GameSide[]
  events: ServerStatEvent[]
  server_time: string
}

export interface Standing {
  season_id: string
  team_id: string
  slot: string
  name: string
  games_played: number
  wins: number
  draws: number
  losses: number
  points: number
  points_for: number
  points_against: number
  point_diff: number
  rank: number
}

export interface PlayerSeasonStat {
  season_id: string
  team_id: string
  player_id: string
  player_name: string
  team_name: string
  games: number
  points: number
  fg2: number
  fg3: number
  ft: number
  reb: number
  ast: number
  stl: number
  blk: number
  foul: number
  points_avg: number | string | null
  reb_avg: number | string | null
  ast_avg: number | string | null
  fg3_avg: number | string | null
  stl_avg: number | string | null
  blk_avg: number | string | null
}

export interface TeamGameResult {
  game_id: string
  team_id: string
  opponent_team_id: string
  side: Side
  result: 'W' | 'D' | 'L'
  points_for: number
  points_against: number
  league_points: number
  double_points: boolean
  forfeited: boolean
  opp_forfeited: boolean
  entry_count: number
}

export interface Submission {
  id: string
  schedule_id: string
  team_id: string
  status: 'draft' | 'submitted'
  submitted_by: string | null
  submitted_at: string | null
  updated_at: string
}

export interface Entry {
  game_id: string
  team_id: string
  player_id: string
  entry_no: number
}

export interface QuarterLineup {
  game_id: string
  team_id: string
  quarter: number
  player_id: string
}

export interface RecordAssignment {
  game_id: string
  team_id: string
  player_id: string
  role: 'scoreboard' | 'scoresheet'
}

export interface RefereeAssignment {
  game_id: string
  team_id: string
  player_id: string
}

export interface Attendee {
  submission_id: string
  player_id: string
}

export interface PlayerGameStat {
  game_id: string
  team_id: string
  player_id: string
  fg2: number
  fg3: number
  ft: number
  reb: number
  ast: number
  stl: number
  blk: number
  foul: number
  points: number
}
