/**
 * 라운드 대진 템플릿과 시즌 일정 생성 (정의서 3장 "라운드 대진 템플릿", "시즌 구성").
 * 표의 앞 팀이 블랙, 뒤 팀이 화이트. 1·2경기는 4쿼터, 3·4경기는 2쿼터.
 */

export type TeamSlot = 'A' | 'B' | 'C' | 'D'
export const TEAM_SLOTS: readonly TeamSlot[] = ['A', 'B', 'C', 'D']

export interface TemplateGame {
  black: TeamSlot
  white: TeamSlot
  record: TeamSlot
  referee: TeamSlot
}

/** ROUND_TEMPLATE[round-1][day-1][game-1] */
type DayGames = readonly [TemplateGame, TemplateGame, TemplateGame, TemplateGame]
const g = (black: TeamSlot, white: TeamSlot, record: TeamSlot, referee: TeamSlot): TemplateGame => ({
  black,
  white,
  record,
  referee,
})

export const ROUND_TEMPLATE: readonly (readonly [DayGames, DayGames, DayGames])[] = [
  // 1라운드
  [
    [g('A', 'B', 'C', 'D'), g('C', 'D', 'A', 'B'), g('C', 'B', 'D', 'A'), g('A', 'D', 'B', 'C')],
    [g('C', 'B', 'A', 'D'), g('D', 'A', 'B', 'C'), g('D', 'B', 'C', 'A'), g('C', 'A', 'D', 'B')],
    [g('B', 'D', 'A', 'C'), g('C', 'A', 'D', 'B'), g('B', 'A', 'C', 'D'), g('C', 'D', 'B', 'A')],
  ],
  // 2라운드
  [
    [g('A', 'B', 'C', 'D'), g('C', 'D', 'A', 'B'), g('A', 'D', 'B', 'C'), g('C', 'B', 'D', 'A')],
    [g('D', 'A', 'B', 'C'), g('C', 'B', 'A', 'D'), g('C', 'A', 'D', 'B'), g('D', 'B', 'C', 'A')],
    [g('C', 'A', 'B', 'D'), g('B', 'D', 'C', 'A'), g('B', 'A', 'D', 'C'), g('C', 'D', 'A', 'B')],
  ],
  // 3라운드
  [
    [g('A', 'B', 'D', 'C'), g('C', 'D', 'B', 'A'), g('A', 'D', 'C', 'B'), g('C', 'B', 'A', 'D')],
    [g('D', 'A', 'C', 'B'), g('C', 'B', 'D', 'A'), g('D', 'B', 'A', 'C'), g('C', 'A', 'B', 'D')],
    [g('B', 'D', 'A', 'C'), g('C', 'A', 'D', 'B'), g('B', 'A', 'C', 'D'), g('C', 'D', 'B', 'A')],
  ],
]

export const GAME_QUARTERS = [4, 4, 2, 2] as const
export const DAYS_PER_ROUND = 3

export interface ScheduleGameInput {
  game_no: number
  kind: 'regular' | 'semifinal' | 'final'
  quarters: number
  black: TeamSlot | null
  white: TeamSlot | null
  record: TeamSlot | null
  referee: TeamSlot | null
}

export interface ScheduleInput {
  seq: number
  kind: 'regular' | 'playoff'
  round: number | null
  day_index: number | null
  game_date: string
  venue?: string | null
  games: ScheduleGameInput[]
}

/** 필요한 일정 수 = 팀당 경기 수 ÷ 2 (+ 플레이오프 1회) */
export function requiredScheduleCount(
  gamesPerTeam = 18,
  includePlayoff = true,
): {
  regular: number
  total: number
} {
  const regular = Math.ceil(gamesPerTeam / 2)
  return { regular, total: regular + (includePlayoff ? 1 : 0) }
}

export function isSaturday(isoDate: string): boolean {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay() === 6
}

function regularDay(seq: number, date: string, venue: string | null): ScheduleInput {
  const roundIndex = Math.floor((seq - 1) / DAYS_PER_ROUND)
  const dayIndex = (seq - 1) % DAYS_PER_ROUND
  const day = ROUND_TEMPLATE[roundIndex % ROUND_TEMPLATE.length]![dayIndex]!
  return {
    seq,
    kind: 'regular',
    round: roundIndex + 1,
    day_index: dayIndex + 1,
    game_date: date,
    venue,
    games: day.map((tg, gi) => ({
      game_no: gi + 1,
      kind: 'regular' as const,
      quarters: GAME_QUARTERS[gi]!,
      ...tg,
    })),
  }
}

function playoffDay(seq: number, date: string, venue: string | null): ScheduleInput {
  return {
    seq,
    kind: 'playoff',
    round: null,
    day_index: null,
    game_date: date,
    venue,
    games: [
      { game_no: 1, kind: 'semifinal', quarters: 4, black: null, white: null, record: null, referee: null },
      { game_no: 2, kind: 'semifinal', quarters: 4, black: null, white: null, record: null, referee: null },
      { game_no: 3, kind: 'final', quarters: 4, black: null, white: null, record: null, referee: null },
    ],
  }
}

/**
 * 고른 날짜(오름차순 정렬)로 정규 일정과 플레이오프 일정을 만든다.
 * 정규 일정 i(0부터)는 라운드 floor(i/3)+1, 일차 i%3+1의 템플릿을 쓴다. 라운드가 3을 넘으면 템플릿을 반복한다.
 */
export function buildSeasonSchedule(
  dates: readonly string[],
  gamesPerTeam = 18,
  venue: string | null = null,
): ScheduleInput[] {
  const { total } = requiredScheduleCount(gamesPerTeam)
  if (dates.length !== total) throw new Error(`날짜 ${total}개를 골라야 합니다 (현재 ${dates.length}개)`)
  if (new Set(dates).size !== dates.length) throw new Error('같은 날짜를 두 번 고를 수 없습니다')
  return previewSeasonSchedule(dates, gamesPerTeam, venue)
}

/**
 * 리그 생성 미리보기: 날짜를 일부만 골라도 고른 만큼 날짜순으로 일정을 채운다.
 * 정규 일정 수를 넘는 날짜(필요한 일정을 다 고른 경우의 마지막 날짜)가 플레이오프다.
 */
export function previewSeasonSchedule(
  dates: readonly string[],
  gamesPerTeam = 18,
  venue: string | null = null,
): ScheduleInput[] {
  const { regular, total } = requiredScheduleCount(gamesPerTeam)
  const sorted = [...new Set(dates)].sort().slice(0, total)
  return sorted.map((date, i) =>
    i < regular ? regularDay(i + 1, date, venue) : playoffDay(i + 1, date, venue),
  )
}

/** 미리보기에서 바꾼 경기 표시용 키 (일정 순번-경기 번호) */
export const swapKey = (seq: number, gameNo: number) => `${seq}-${gameNo}`

/**
 * 미리보기에서 ⇄로 고른 정규 경기의 블랙·화이트를 바꾼다. 기록·심판 담당 팀은 그대로 둔다.
 * 플레이오프는 순위로 정해지므로 바꾸지 않는다.
 */
export function applySideSwaps(items: readonly ScheduleInput[], swaps: ReadonlySet<string>): ScheduleInput[] {
  return items.map((it) =>
    it.kind !== 'regular'
      ? it
      : {
          ...it,
          games: it.games.map((g) =>
            swaps.has(swapKey(it.seq, g.game_no)) ? { ...g, black: g.white, white: g.black } : g,
          ),
        },
  )
}
