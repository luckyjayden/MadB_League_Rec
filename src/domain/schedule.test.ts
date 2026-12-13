import { readFileSync } from 'node:fs'
import {
  ROUND_TEMPLATE,
  buildSeasonSchedule,
  previewSeasonSchedule,
  applySideSwaps,
  swapKey,
  requiredScheduleCount,
  isSaturday,
  TEAM_SLOTS,
} from './schedule'

/** 정의서 표를 직접 읽어 템플릿과 대조한다 */
function parseDefinitionTemplate() {
  const md = readFileSync(new URL('../../docs/PROJECT_DEFINITION.md', import.meta.url), 'utf8')
  const rows = [...md.matchAll(/^\| (\d)일차 \| (\d)경기 \((\d)Q\) \| (.+?) \| (.+?) \| (.+?) \|$/gm)]
  expect(rows).toHaveLength(12)
  return rows.map((r) => ({
    day: Number(r[1]),
    game: Number(r[2]),
    quarters: Number(r[3]),
    rounds: [r[4]!, r[5]!, r[6]!].map((cell) => {
      const m = cell.trim().match(/^(\w) vs (\w) · 기록 (\w) · 심판 (\w)$/)
      expect(m).not.toBeNull()
      return { black: m![1], white: m![2], record: m![3], referee: m![4] }
    }),
  }))
}

describe('라운드 대진 템플릿', () => {
  it('정의서 표와 정확히 일치한다', () => {
    for (const row of parseDefinitionTemplate()) {
      for (let r = 0; r < 3; r++) {
        expect(
          ROUND_TEMPLATE[r]![row.day - 1]![row.game - 1],
          `${r + 1}R ${row.day}일차 ${row.game}경기`,
        ).toEqual(row.rounds[r])
      }
    }
  })

  it('하루 각 팀은 4쿼터 1경기·2쿼터 1경기를 뛰고 기록 1경기·심판 1경기를 맡는다', () => {
    for (const round of ROUND_TEMPLATE) {
      for (const day of round) {
        for (const t of TEAM_SLOTS) {
          const played = day.map((gm, i) => ({ gm, i })).filter(({ gm }) => gm.black === t || gm.white === t)
          expect(played.map(({ i }) => (i < 2 ? 4 : 2)).sort()).toEqual([2, 4])
          expect(day.filter((gm) => gm.record === t)).toHaveLength(1)
          expect(day.filter((gm) => gm.referee === t)).toHaveLength(1)
        }
        for (const gm of day) expect(new Set([gm.black, gm.white, gm.record, gm.referee]).size).toBe(4)
      }
    }
  })

  it('라운드마다 6개 대진이 4쿼터 1번, 2쿼터 1번씩 열린다', () => {
    for (const round of ROUND_TEMPLATE) {
      const byPair = new Map<string, number[]>()
      round.forEach((day) =>
        day.forEach((gm, i) => {
          const key = [gm.black, gm.white].sort().join('')
          byPair.set(key, [...(byPair.get(key) ?? []), i < 2 ? 4 : 2])
        }),
      )
      expect(byPair.size).toBe(6)
      for (const qs of byPair.values()) expect(qs.sort()).toEqual([2, 4])
    }
  })
})

describe('시즌 일정 생성', () => {
  const dates = [
    '2026-07-11',
    '2026-07-25',
    '2026-08-08',
    '2026-08-22',
    '2026-09-05',
    '2026-09-19',
    '2026-10-17',
    '2026-10-31',
    '2026-11-14',
    '2026-11-28',
  ]

  it('필요한 일정 수는 팀당 경기 수 ÷ 2 + 플레이오프 1회', () => {
    expect(requiredScheduleCount(18)).toEqual({ regular: 9, total: 10 })
  })

  it('정규 9회 36경기 + 플레이오프 3경기 = 39경기, 팀당 정규 18경기', () => {
    const items = buildSeasonSchedule([...dates].reverse())
    expect(items).toHaveLength(10)
    expect(items.map((i) => i.game_date)).toEqual(dates)
    expect(items.flatMap((i) => i.games)).toHaveLength(39)
    for (const t of TEAM_SLOTS) {
      const n = items
        .filter((i) => i.kind === 'regular')
        .flatMap((i) => i.games)
        .filter((gm) => gm.black === t || gm.white === t)
      expect(n).toHaveLength(18)
    }
    expect(items[3]).toMatchObject({ round: 2, day_index: 1 })
    expect(items[9]!.games.map((gm) => gm.kind)).toEqual(['semifinal', 'semifinal', 'final'])
  })

  it('날짜 수가 틀리거나 중복이면 거부한다', () => {
    expect(() => buildSeasonSchedule(dates.slice(1))).toThrow('날짜 10개')
    expect(() => buildSeasonSchedule([...dates.slice(1), dates[1]!])).toThrow('같은 날짜')
  })

  it('미리보기는 고른 날짜만큼 날짜순으로 채우고, 다 고르면 마지막이 플레이오프', () => {
    const part = previewSeasonSchedule([dates[2]!, dates[0]!])
    expect(part.map((i) => [i.seq, i.kind, i.round, i.day_index, i.game_date])).toEqual([
      [1, 'regular', 1, 1, dates[0]],
      [2, 'regular', 1, 2, dates[2]],
    ])
    expect(previewSeasonSchedule(dates.slice(0, 9)).every((i) => i.kind === 'regular')).toBe(true)
    expect(previewSeasonSchedule(dates)).toEqual(buildSeasonSchedule(dates))
  })

  it('⇄로 바꾼 정규 경기만 블랙·화이트가 바뀌고 기록·심판 담당은 그대로', () => {
    const items = buildSeasonSchedule(dates)
    const swapped = applySideSwaps(items, new Set([swapKey(1, 3), swapKey(10, 1)]))
    // 1라운드 1일차 3경기: C vs B · 기록 D · 심판 A
    expect(swapped[0]!.games[2]).toMatchObject({ black: 'B', white: 'C', record: 'D', referee: 'A' })
    expect(swapped[0]!.games[0]).toEqual(items[0]!.games[0])
    expect(swapped[9]).toEqual(items[9])
  })

  it('토요일 판정', () => {
    expect(isSaturday('2026-07-11')).toBe(true)
    expect(isSaturday('2026-07-12')).toBe(false)
  })
})
