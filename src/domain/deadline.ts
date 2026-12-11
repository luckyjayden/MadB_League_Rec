/**
 * 제출 기간 표시용 계산 (정의서 3장 "제출 규칙"). 권한 판정의 기준은 DB(submission_opens/deadline)다.
 * 리그 기본 시간대 Asia/Seoul은 서머타임이 없어 UTC+9 고정 오프셋으로 계산한다.
 */
export const LEAGUE_TIMEZONE = 'Asia/Seoul'
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000

function seoulMidnightUtc(isoDate: string, addDays: number): Date {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d! + addDays) - SEOUL_OFFSET_MS)
}

/** D-5 00:00 (월요일) */
export function submissionOpensAt(gameDate: string): Date {
  return seoulMidnightUtc(gameDate, -5)
}

/** D-2 24:00 (목요일 24:00 = 금요일 00:00) */
export function submissionDeadlineAt(gameDate: string): Date {
  return seoulMidnightUtc(gameDate, -1)
}

export type SubmissionWindowState = 'not_open' | 'open' | 'closed'

export function submissionWindowState(gameDate: string, now: Date = new Date()): SubmissionWindowState {
  if (now < submissionOpensAt(gameDate)) return 'not_open'
  if (now < submissionDeadlineAt(gameDate)) return 'open'
  return 'closed'
}

/** 리그 시간대 기준 오늘 날짜 (YYYY-MM-DD) */
export function leagueToday(now: Date = new Date()): string {
  return new Date(now.getTime() + SEOUL_OFFSET_MS).toISOString().slice(0, 10)
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

export function formatKoreanDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const wd = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay()
  return `${m}월 ${d}일 (${WEEKDAYS[wd]})`
}

/** 짧은 날짜: "11/14 토" */
export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const wd = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay()
  return `${m}/${d} ${WEEKDAYS[wd]}`
}

export function formatDeadline(date: Date): string {
  const s = new Date(date.getTime() + SEOUL_OFFSET_MS)
  // 금요일 00:00은 "목요일 24:00"으로 표기한다
  if (s.getUTCHours() === 0 && s.getUTCMinutes() === 0) {
    const prev = new Date(s.getTime() - 86400000)
    return `${prev.getUTCMonth() + 1}월 ${prev.getUTCDate()}일 (${WEEKDAYS[prev.getUTCDay()]}) 24:00`
  }
  return `${s.getUTCMonth() + 1}월 ${s.getUTCDate()}일 (${WEEKDAYS[s.getUTCDay()]}) ${String(s.getUTCHours()).padStart(2, '0')}:${String(s.getUTCMinutes()).padStart(2, '0')}`
}
