/**
 * 쿼터 로테이션 (정의서 3장 "제출서 작성").
 * - 제출서 엔트리 순서(기본 순서)를 따라 쿼터마다 이어지는 5명이 들어간다. 마지막 번호 다음은 1번.
 * - 두 번째 경기는 첫 경기 마지막 쿼터의 다음 번호부터 이어지고, 그 경기 엔트리에서 빠진 선수는 건너뛴다.
 * - 연장은 로테이션에 넣지 않는다.
 * 제외가 없을 때 q번째 쿼터(하루 누적)의 k번째 = ((q − 1) × 5 + k − 1) mod n + 1 과 같다.
 */

export const PLAYERS_ON_COURT = 5

export interface GameRotationInput {
  /** 이 경기의 정규 쿼터 수 (4 또는 2) */
  quarters: number
  /** 이 경기에서 빠지는 선수 ID (기본 엔트리 중) */
  excluded?: readonly string[]
}

export interface GameRotation {
  /** 이 경기 엔트리 (기본 순서에서 제외 선수를 뺀 순서, 번호 1부터) */
  entries: string[]
  /** quarterLineups[q-1] = 그 쿼터 출전 선수(로테이션 순서) */
  quarterLineups: string[][]
}

export function buildDayRotation(
  baseEntries: readonly string[],
  games: readonly GameRotationInput[],
): GameRotation[] {
  if (new Set(baseEntries).size !== baseEntries.length) throw new Error('엔트리에 같은 선수가 두 번 있습니다')
  const n = baseEntries.length
  let pointer = 0
  return games.map((game) => {
    const excluded = new Set(game.excluded ?? [])
    const eligible = baseEntries.filter((p) => !excluded.has(p))
    const quarterLineups: string[][] = []
    for (let q = 0; q < game.quarters; q++) {
      const take = Math.min(PLAYERS_ON_COURT, eligible.length)
      const lineup: string[] = []
      let scanned = 0
      while (lineup.length < take && scanned < n * 2) {
        const candidate = baseEntries[pointer % n]!
        pointer = (pointer + 1) % n
        scanned++
        if (!excluded.has(candidate) && !lineup.includes(candidate)) lineup.push(candidate)
      }
      quarterLineups.push(lineup)
    }
    return { entries: eligible, quarterLineups }
  })
}

/** 엔트리 9명 이상이면 그 경기 승점 2배 */
export const DOUBLE_POINTS_MIN_ENTRIES = 9
export function isDoublePoints(entryCount: number): boolean {
  return entryCount >= DOUBLE_POINTS_MIN_ENTRIES
}
