import type { PlayerSeasonStat } from '@/application/types'

// 개인 기록 6개 항목 (정의서 6장 위젯 2)
export const LEADER_CATEGORIES: { key: keyof PlayerSeasonStat; label: string }[] = [
  { key: 'points_avg', label: '득점' },
  { key: 'reb_avg', label: '리바운드' },
  { key: 'ast_avg', label: '어시스트' },
  { key: 'fg3_avg', label: '3점' },
  { key: 'stl_avg', label: '스틸' },
  { key: 'blk_avg', label: '블록' },
]

export function sortLeaders(rows: PlayerSeasonStat[], key: keyof PlayerSeasonStat): PlayerSeasonStat[] {
  return rows
    .filter((r) => r.games > 0)
    .sort((a, b) => Number(b[key] ?? 0) - Number(a[key] ?? 0) || a.player_name.localeCompare(b.player_name))
}
