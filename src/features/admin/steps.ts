/** 리그 생성 단계 (경로의 ?step= 값과 같다). 1단계(기본 정보)는 /admin/seasons/new 에서 리그를 만든다 */
export const CREATE_STEPS = [
  { key: 'teams', label: '리그 기본 정보' },
  { key: 'draft', label: '팀 드래프트' },
  { key: 'schedule', label: '리그 일정' },
] as const

/** 생성이 끝난 리그의 설정 항목 (경로의 ?tab= 값과 같다) */
export const SETTINGS_TABS = [
  { key: 'schedule', label: '일정·대진' },
  { key: 'teams', label: '팀·주장' },
  { key: 'draft', label: '드래프트' },
  { key: 'forfeit', label: '몰수 처리 값' },
] as const
