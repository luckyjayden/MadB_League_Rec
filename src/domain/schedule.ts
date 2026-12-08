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

/**
 * 고른 날짜(오름차순 정렬)로 정규 일정과 플레이오프 일정을 만든다.
 * 정규 일정 i(0부터)는 라운드 floor(i/3)+1, 일차 i%3+1의 템플릿을 쓴다. 라운드가 3을 넘으면 템플릿을 반복한다.
 */
export function buildSeasonSchedule(
  dates: readonly string[],
  gamesPerTeam = 18,
  venue: string | null = null,
): ScheduleInput[] {
  const { regular, total } = requiredScheduleCount(gamesPerTeam)
  if (dates.length !== total) throw new Error(`날짜 ${total}개를 골라야 합니다 (현재 ${dates.length}개)`)
  const sorted = [...dates].sort()
  if (new Set(sorted).size !== sorted.length) throw new Error('같은 날짜를 두 번 고를 수 없습니다')
  const items: ScheduleInput[] = []
  for (let i = 0; i < regular; i++) {
    const roundIndex = Math.floor(i / DAYS_PER_ROUND)
    const dayIndex = i % DAYS_PER_ROUND
    const day = ROUND_TEMPLATE[roundIndex % ROUND_TEMPLATE.length]![dayIndex]!
    items.push({
      seq: i + 1,
      kind: 'regular',
      round: roundIndex + 1,
      day_index: dayIndex + 1,
      game_date: sorted[i]!,
      venue,
      games: day.map((tg, gi) => ({
        game_no: gi + 1,
        kind: 'regular' as const,
        quarters: GAME_QUARTERS[gi]!,
        ...tg,
      })),
    })
  }
  items.push({
    seq: regular + 1,
    kind: 'playoff',
    round: null,
    day_index: null,
    game_date: sorted[regular]!,
    venue,
    games: [
      { game_no: 1, kind: 'semifinal', quarters: 4, black: null, white: null, record: null, referee: null },
      { game_no: 2, kind: 'semifinal', quarters: 4, black: null, white: null, record: null, referee: null },
      { game_no: 3, kind: 'final', quarters: 4, black: null, white: null, record: null, referee: null },
    ],
  })
  return items
}
