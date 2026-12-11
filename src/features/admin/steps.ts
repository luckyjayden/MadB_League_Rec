/** 리그 생성·관리 단계 (경로의 ?tab= 값과 같다) */
export const SEASON_STEPS = [
  { key: 'teams', label: '리그 기본 정보' },
  { key: 'draft', label: '팀 드래프트' },
  { key: 'schedule', label: '리그 일정' },
  { key: 'settings', label: '설정' },
] as const
