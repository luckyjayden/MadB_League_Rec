/** 기록 항목과 득점·합계 계산 (정의서 4장 "기록 항목"). 서버 뷰(player_game_stats)와 같은 규칙이다. */

export const STAT_TYPES = ['fg2', 'fg3', 'ft', 'reb', 'ast', 'stl', 'blk', 'foul'] as const
export type StatType = (typeof STAT_TYPES)[number]

export const STAT_LABELS: Record<StatType, string> = {
  fg2: '2점',
  fg3: '3점',
  ft: '1점',
  reb: '리바운드',
  ast: '어시스트',
  stl: '스틸',
  blk: '블록',
  foul: '파울',
}

export const STAT_SHORT_LABELS: Record<StatType, string> = {
  fg2: '2점',
  fg3: '3점',
  ft: '1점',
  reb: '리바',
  ast: '어시',
  stl: '스틸',
  blk: '블록',
  foul: '파울',
}

export function statPoints(stat: StatType): number {
  return stat === 'ft' ? 1 : stat === 'fg2' ? 2 : stat === 'fg3' ? 3 : 0
}

export function isStatType(value: unknown): value is StatType {
  return typeof value === 'string' && (STAT_TYPES as readonly string[]).includes(value)
}

/** 합계 계산에 필요한 이벤트 최소 형태. 실행 취소는 반대 부호의 보상 이벤트로 들어온다. */
export interface StatEventLike {
  id: string
  team_id: string
  player_id: string
  stat: StatType
  delta: number
  quarter: number
  undo_of?: string | null
}

export type StatLine = Record<StatType, number> & { points: number }

export function emptyStatLine(): StatLine {
  return { fg2: 0, fg3: 0, ft: 0, reb: 0, ast: 0, stl: 0, blk: 0, foul: 0, points: 0 }
}

export function addToLine(line: StatLine, stat: StatType, delta: number): void {
  line[stat] += delta
  line.points += delta * statPoints(stat)
}

export interface GameTotals {
  byPlayer: Map<string, StatLine>
  byTeam: Map<string, StatLine>
  /** key = `${teamId}:${quarter}` */
  foulsByTeamQuarter: Map<string, number>
}

export function computeTotals(events: Iterable<StatEventLike>): GameTotals {
  const byPlayer = new Map<string, StatLine>()
  const byTeam = new Map<string, StatLine>()
  const foulsByTeamQuarter = new Map<string, number>()
  for (const e of events) {
    const pKey = `${e.team_id}:${e.player_id}`
    let pl = byPlayer.get(pKey)
    if (!pl) byPlayer.set(pKey, (pl = emptyStatLine()))
    addToLine(pl, e.stat, e.delta)
    let tl = byTeam.get(e.team_id)
    if (!tl) byTeam.set(e.team_id, (tl = emptyStatLine()))
    addToLine(tl, e.stat, e.delta)
    if (e.stat === 'foul') {
      const fk = `${e.team_id}:${e.quarter}`
      foulsByTeamQuarter.set(fk, (foulsByTeamQuarter.get(fk) ?? 0) + e.delta)
    }
  }
  return { byPlayer, byTeam, foulsByTeamQuarter }
}

export function playerLine(totals: GameTotals, teamId: string, playerId: string): StatLine {
  return totals.byPlayer.get(`${teamId}:${playerId}`) ?? emptyStatLine()
}

export function teamLine(totals: GameTotals, teamId: string | null | undefined): StatLine {
  return (teamId && totals.byTeam.get(teamId)) || emptyStatLine()
}

export function teamFouls(totals: GameTotals, teamId: string | null | undefined, quarter: number): number {
  if (!teamId) return 0
  return totals.foulsByTeamQuarter.get(`${teamId}:${quarter}`) ?? 0
}

/**
 * 실행 취소 대상: 내가 입력한 이벤트 중 아직 취소되지 않은 마지막 일반 입력.
 * `events`는 입력 순서대로 정렬되어 있어야 한다.
 */
export function findLastUndoable<T extends StatEventLike>(
  events: readonly T[],
  predicate: (e: T) => boolean,
): T | null {
  const undone = new Set<string>()
  for (const e of events) if (e.undo_of) undone.add(e.undo_of)
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!
    if (e.undo_of || undone.has(e.id) || !predicate(e)) continue
    return e
  }
  return null
}
