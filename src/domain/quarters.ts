/** 쿼터 번호 규칙: 정규 쿼터 1..N, 연장 k = N + k. 연장은 출전 쿼터 통계에서 제외한다. */

export function quarterLabel(quarter: number, regulationQuarters: number): string {
  if (quarter <= regulationQuarters) return `${quarter}쿼터`
  const ot = quarter - regulationQuarters
  return ot === 1 ? '연장' : `연장${ot}`
}

export function quarterShortLabel(quarter: number, regulationQuarters: number): string {
  if (quarter <= regulationQuarters) return `${quarter}Q`
  const ot = quarter - regulationQuarters
  return ot === 1 ? 'OT' : `OT${ot}`
}

export function isOvertime(quarter: number, regulationQuarters: number): boolean {
  return quarter > regulationQuarters
}

export function availableQuarters(regulationQuarters: number, overtimeCount: number): number[] {
  return Array.from({ length: regulationQuarters + overtimeCount }, (_, i) => i + 1)
}

export type GameKind = 'regular' | 'semifinal' | 'final'

/** 동점으로 끝났을 때 다음에 할 일 */
export function tieResolution(
  kind: GameKind,
  overtimeCount: number,
): 'overtime' | 'draw' | 'overtime_or_shootout' {
  if (kind === 'regular') return overtimeCount === 0 ? 'overtime' : 'draw'
  return overtimeCount === 0 ? 'overtime' : 'overtime_or_shootout'
}

export function winPoints(quarters: number): number {
  return quarters === 4 ? 3 : 2
}
