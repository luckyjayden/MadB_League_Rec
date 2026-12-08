import { computeTotals, findLastUndoable, playerLine, teamFouls, teamLine, type StatEventLike } from './stats'
import { availableQuarters, quarterLabel, tieResolution } from './quarters'
import {
  formatDeadline,
  leagueToday,
  submissionDeadlineAt,
  submissionOpensAt,
  submissionWindowState,
} from './deadline'

const ev = (id: string, p: Partial<StatEventLike>): StatEventLike => ({
  id,
  team_id: 'T1',
  player_id: 'P1',
  stat: 'fg2',
  delta: 1,
  quarter: 1,
  ...p,
})

describe('기록 합계', () => {
  it('선수 득점 = 1점 + 2점×2 + 3점×3, 팀 득점은 선수 합', () => {
    const t = computeTotals([
      ev('1', { stat: 'fg2' }),
      ev('2', { stat: 'fg3' }),
      ev('3', { stat: 'ft' }),
      ev('4', { stat: 'fg2', player_id: 'P2' }),
      ev('5', { stat: 'fg2', player_id: 'P2', delta: -1 }),
      ev('6', { stat: 'reb' }),
    ])
    expect(playerLine(t, 'T1', 'P1')).toMatchObject({ points: 6, fg2: 1, fg3: 1, ft: 1, reb: 1 })
    expect(playerLine(t, 'T1', 'P2').points).toBe(0)
    expect(teamLine(t, 'T1').points).toBe(6)
  })

  it('팀파울은 쿼터별로 따로 센다', () => {
    const t = computeTotals([
      ev('1', { stat: 'foul', quarter: 1 }),
      ev('2', { stat: 'foul', quarter: 1, player_id: 'P2' }),
      ev('3', { stat: 'foul', quarter: 2 }),
      ev('4', { stat: 'foul', quarter: 5 }),
    ])
    expect(teamFouls(t, 'T1', 1)).toBe(2)
    expect(teamFouls(t, 'T1', 2)).toBe(1)
    expect(teamFouls(t, 'T1', 3)).toBe(0)
    expect(teamFouls(t, 'T1', 5)).toBe(1)
  })

  it('실행 취소 대상은 아직 취소되지 않은 마지막 일반 입력', () => {
    const events = [ev('1', {}), ev('2', {}), ev('u2', { delta: -1, undo_of: '2' })]
    expect(findLastUndoable(events, () => true)?.id).toBe('1')
    expect(findLastUndoable([ev('x', { team_id: 'T2' })], (e) => e.team_id === 'T1')).toBeNull()
  })
})

describe('쿼터·동점 규칙', () => {
  it('연장 라벨과 쿼터 범위', () => {
    expect(quarterLabel(4, 4)).toBe('4쿼터')
    expect(quarterLabel(5, 4)).toBe('연장')
    expect(quarterLabel(4, 2)).toBe('연장2')
    expect(availableQuarters(2, 1)).toEqual([1, 2, 3])
  })
  it('정규: 동점 → 연장 → 무승부, 플레이오프: 연장 → 재연장/승부 자유투', () => {
    expect(tieResolution('regular', 0)).toBe('overtime')
    expect(tieResolution('regular', 1)).toBe('draw')
    expect(tieResolution('final', 0)).toBe('overtime')
    expect(tieResolution('semifinal', 1)).toBe('overtime_or_shootout')
  })
})

describe('제출 기간', () => {
  it('토요일 경기: 월요일 00:00 시작, 목요일 24:00 마감 (Asia/Seoul)', () => {
    expect(submissionOpensAt('2027-03-13').toISOString()).toBe('2027-03-07T15:00:00.000Z')
    expect(submissionDeadlineAt('2027-03-13').toISOString()).toBe('2027-03-11T15:00:00.000Z')
    expect(formatDeadline(submissionDeadlineAt('2027-03-13'))).toBe('3월 11일 (목) 24:00')
  })
  it('기간 상태', () => {
    expect(submissionWindowState('2027-03-13', new Date('2027-03-07T14:59:59Z'))).toBe('not_open')
    expect(submissionWindowState('2027-03-13', new Date('2027-03-11T14:59:59Z'))).toBe('open')
    expect(submissionWindowState('2027-03-13', new Date('2027-03-11T15:00:00Z'))).toBe('closed')
  })
  it('리그 시간대 기준 오늘', () => {
    expect(leagueToday(new Date('2027-03-12T15:30:00Z'))).toBe('2027-03-13')
  })
})
