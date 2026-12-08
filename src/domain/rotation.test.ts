import { buildDayRotation, isDoublePoints } from './rotation'

const P = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1))

describe('쿼터 로테이션', () => {
  it('정의서 예시: 엔트리 8명, 4Q + 2Q', () => {
    const [first, second] = buildDayRotation(P(8), [{ quarters: 4 }, { quarters: 2 }])
    expect(first!.quarterLineups).toEqual([
      ['1', '2', '3', '4', '5'],
      ['6', '7', '8', '1', '2'],
      ['3', '4', '5', '6', '7'],
      ['8', '1', '2', '3', '4'],
    ])
    expect(second!.quarterLineups).toEqual([
      ['5', '6', '7', '8', '1'],
      ['2', '3', '4', '5', '6'],
    ])
  })

  it('제외가 없으면 공식 ((q−1)×5+k−1) mod n + 1 과 같다', () => {
    for (const n of [5, 6, 7, 9, 10, 12]) {
      const games = buildDayRotation(P(n), [{ quarters: 4 }, { quarters: 2 }])
      const all = games.flatMap((gm) => gm.quarterLineups)
      all.forEach((lineup, qi) => {
        const expected = [1, 2, 3, 4, 5].map((k) => String(((qi * 5 + k - 1) % n) + 1))
        expect(lineup).toEqual(expected)
      })
    }
  })

  it('두 번째 경기에서 빠진 선수는 건너뛰고 이어서 돈다', () => {
    // 8명, 두 번째 경기에서 6번 조퇴. 첫 경기 4쿼터 마지막은 8,1,2,3,4 → 다음은 5부터
    const [, second] = buildDayRotation(P(8), [{ quarters: 4 }, { quarters: 2, excluded: ['6'] }])
    expect(second!.entries).toEqual(['1', '2', '3', '4', '5', '7', '8'])
    expect(second!.quarterLineups[0]).toEqual(['5', '7', '8', '1', '2'])
    expect(second!.quarterLineups[1]).toEqual(['3', '4', '5', '7', '8'])
  })

  it('엔트리가 5명이면 매 쿼터 같은 5명, 5명 미만이면 전원', () => {
    const [a] = buildDayRotation(P(5), [{ quarters: 4 }])
    for (const l of a!.quarterLineups) expect([...l].sort()).toEqual(P(5))
    const [b] = buildDayRotation(P(4), [{ quarters: 2 }])
    expect(b!.quarterLineups[0]).toHaveLength(4)
  })

  it('한 쿼터 안에 같은 선수가 두 번 나오지 않는다', () => {
    const games = buildDayRotation(P(6), [{ quarters: 4 }, { quarters: 2, excluded: ['2'] }])
    for (const gm of games) for (const l of gm.quarterLineups) expect(new Set(l).size).toBe(l.length)
  })

  it('중복 엔트리는 거부한다', () => {
    expect(() => buildDayRotation(['1', '1', '2'], [{ quarters: 2 }])).toThrow()
  })

  it('엔트리 9명 이상이면 승점 2배', () => {
    expect(isDoublePoints(8)).toBe(false)
    expect(isDoublePoints(9)).toBe(true)
  })
})
