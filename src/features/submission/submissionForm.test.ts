import type { Game } from '@/application/types'
import {
  deriveGames,
  emptyForm,
  reorderEntries,
  setLineupOverride,
  toPayload,
  toggleAttendee,
  toggleEntry,
  toggleExcluded,
  validateForSubmit,
} from './submissionForm'

const game = (id: string, game_no: number, quarters: number): Game => ({
  id,
  schedule_id: 's',
  game_no,
  kind: 'regular',
  quarters,
  black_team_id: 'T',
  white_team_id: 'O',
  record_team_id: null,
  referee_team_id: null,
  status: 'scheduled',
  overtime_count: 0,
  shootout_winner_team_id: null,
  black_forfeit: false,
  white_forfeit: false,
  started_at: null,
  finalized_at: null,
})
const G1 = game('g1', 1, 4)
const G3 = game('g3', 3, 2)
const RG = { ...game('g2', 2, 4), black_team_id: 'X', white_team_id: 'Y', record_team_id: 'T' }
const P = Array.from({ length: 10 }, (_, i) => `p${i + 1}`)

function filled(n = 8) {
  let f = emptyForm()
  for (const p of P.slice(0, n)) f = toggleAttendee(f, p)
  for (const p of P.slice(0, n)) f = toggleEntry(f, p)
  return f
}

describe('제출서 폼', () => {
  it('참석자·엔트리만 정하면 두 경기 쿼터 명단이 이어서 만들어진다', () => {
    const [a, b] = deriveGames(filled(8), [G1, G3])
    expect(a!.lineups[3]).toEqual(['p8', 'p1', 'p2', 'p3', 'p4'])
    expect(b!.lineups[0]).toEqual(['p5', 'p6', 'p7', 'p8', 'p1'])
  })

  it('경기별 제외 선수는 그 경기 엔트리에서 빠지고 2배 판정도 경기별', () => {
    let f = filled(9)
    f = toggleExcluded(f, 'g3', 'p9')
    const [a, b] = deriveGames(f, [G1, G3])
    expect(a!.entries).toHaveLength(9)
    expect(a!.doublePoints).toBe(true)
    expect(b!.entries).toHaveLength(8)
    expect(b!.doublePoints).toBe(false)
  })

  it('참석자를 빼면 엔트리와 담당에서도 빠진다', () => {
    let f = filled(8)
    f = { ...f, scoreboard: 'p3' }
    f = toggleAttendee(f, 'p3')
    expect(f.baseEntries).not.toContain('p3')
    expect(f.scoreboard).toBeNull()
  })

  it('쿼터 명단 수정은 유지되다가 엔트리 순서가 바뀌면 자동 명단으로 돌아간다', () => {
    let f = filled(8)
    f = setLineupOverride(f, 'g1', 1, ['p1', 'p2', 'p3', 'p4', 'p6'])
    expect(deriveGames(f, [G1, G3])[0]!.edited[0]).toBe(true)
    f = reorderEntries(f, 0, 7)
    expect(f.baseEntries[7]).toBe('p1')
    expect(deriveGames(f, [G1, G3])[0]!.edited[0]).toBe(false)
  })

  it('제출 전 검사와 서버 전송 형식', () => {
    const f = filled(8)
    const duty = { recordGame: RG, refereeGame: undefined }
    expect(validateForSubmit(f, [G1, G3], duty)).toEqual([
      '전광판 담당 1명을 고르세요',
      '기록지 담당 2명을 고르세요',
    ])
    const ok = { ...f, scoreboard: 'p1', scoresheets: ['p2', 'p3'] }
    expect(validateForSubmit(ok, [G1, G3], duty)).toEqual([])
    const payload = toPayload(ok, [G1, G3], duty)
    expect(payload.games[0]!.lineups).toHaveLength(4)
    expect(payload.record_assignments).toEqual([
      { game_id: 'g2', player_id: 'p1', role: 'scoreboard' },
      { game_id: 'g2', player_id: 'p2', role: 'scoresheet' },
      { game_id: 'g2', player_id: 'p3', role: 'scoresheet' },
    ])
    expect(
      validateForSubmit(filled(4), [G1, G3], { recordGame: undefined, refereeGame: undefined })[0],
    ).toMatch(/5명 이상/)
  })
})
