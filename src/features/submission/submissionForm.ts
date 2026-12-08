/**
 * 제출서 작성 상태와 변환 (정의서 3장 "제출서 작성").
 * 참석자와 엔트리 순번만 정하면 그 팀이 뛰는 두 경기의 쿼터별 출전 명단이 자동으로 만들어진다.
 * 주장이 고친 쿼터 명단(overrides)은 엔트리·제외 선수가 바뀌면 자동 명단으로 되돌아간다.
 */
import { buildDayRotation, isDoublePoints } from '@/domain/rotation'
import type { ScheduleDetail } from '@/application/queries'
import type { Game } from '@/application/types'

export interface SubmissionForm {
  attendees: string[]
  baseEntries: string[]
  excluded: Record<string, string[]>
  overrides: Record<string, string[]>
  scoreboard: string | null
  scoresheets: (string | null)[]
  referees: (string | null)[]
}

export interface DerivedGame {
  game: Game
  entries: string[]
  autoLineups: string[][]
  lineups: string[][]
  edited: boolean[]
  doublePoints: boolean
}

export function playingGames(games: Game[], teamId: string): Game[] {
  return games
    .filter((g) => g.black_team_id === teamId || g.white_team_id === teamId)
    .sort((a, b) => a.game_no - b.game_no)
}

export function emptyForm(): SubmissionForm {
  return {
    attendees: [],
    baseEntries: [],
    excluded: {},
    overrides: {},
    scoreboard: null,
    scoresheets: [null, null],
    referees: [null, null, null],
  }
}

/** 저장된 제출서로 폼을 복원한다 */
export function formFromDetail(detail: ScheduleDetail, teamId: string): SubmissionForm {
  const sub = detail.submissions.find((s) => s.team_id === teamId)
  if (!sub) return emptyForm()
  const myGames = playingGames(detail.games, teamId)
  const entriesOf = (gid: string) =>
    detail.entries
      .filter((e) => e.game_id === gid && e.team_id === teamId)
      .sort((a, b) => a.entry_no - b.entry_no)
      .map((e) => e.player_id)
  const base: string[] = []
  for (const g of myGames) for (const p of entriesOf(g.id)) if (!base.includes(p)) base.push(p)
  const excluded: Record<string, string[]> = {}
  for (const g of myGames) excluded[g.id] = base.filter((p) => !entriesOf(g.id).includes(p))

  const form: SubmissionForm = {
    ...emptyForm(),
    attendees: detail.attendees.filter((a) => a.submission_id === sub.id).map((a) => a.player_id),
    baseEntries: base,
    excluded,
  }
  // 저장된 쿼터 명단이 자동 명단과 다르면 수정본으로 보관
  const derived = deriveGames(form, myGames)
  for (const dg of derived) {
    for (let q = 1; q <= dg.game.quarters; q++) {
      const saved = detail.lineups
        .filter((l) => l.game_id === dg.game.id && l.team_id === teamId && l.quarter === q)
        .map((l) => l.player_id)
      const auto = dg.autoLineups[q - 1] ?? []
      if (saved.length && !sameSet(saved, auto))
        form.overrides[`${dg.game.id}:${q}`] = sortBy(saved, dg.entries)
    }
  }
  const recGame = detail.games.find((g) => g.record_team_id === teamId)
  const refGame = detail.games.find((g) => g.referee_team_id === teamId)
  const rec = detail.recordAssignments.filter((r) => r.team_id === teamId && r.game_id === recGame?.id)
  form.scoreboard = rec.find((r) => r.role === 'scoreboard')?.player_id ?? null
  const sheets = rec.filter((r) => r.role === 'scoresheet').map((r) => r.player_id)
  form.scoresheets = [sheets[0] ?? null, sheets[1] ?? null]
  const refs = detail.refereeAssignments
    .filter((r) => r.team_id === teamId && r.game_id === refGame?.id)
    .map((r) => r.player_id)
  form.referees = [refs[0] ?? null, refs[1] ?? null, refs[2] ?? null]
  return form
}

function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((x) => b.includes(x))
}
function sortBy(ids: string[], order: string[]) {
  return [...ids].sort((x, y) => order.indexOf(x) - order.indexOf(y))
}

export function deriveGames(form: SubmissionForm, myGames: Game[]): DerivedGame[] {
  const base = form.baseEntries.filter((p) => form.attendees.includes(p))
  const rotation = base.length
    ? buildDayRotation(
        base,
        myGames.map((g) => ({ quarters: g.quarters, excluded: form.excluded[g.id] ?? [] })),
      )
    : myGames.map((g) => ({
        entries: [] as string[],
        quarterLineups: Array.from({ length: g.quarters }, () => [] as string[]),
      }))
  return myGames.map((game, i) => {
    const r = rotation[i]!
    const lineups = r.quarterLineups.map((auto, qi) => form.overrides[`${game.id}:${qi + 1}`] ?? auto)
    return {
      game,
      entries: r.entries,
      autoLineups: r.quarterLineups,
      lineups,
      edited: r.quarterLineups.map((_, qi) => !!form.overrides[`${game.id}:${qi + 1}`]),
      doublePoints: isDoublePoints(r.entries.length),
    }
  })
}

/** 참석자를 빼면 엔트리·담당에서도 빠진다 */
export function toggleAttendee(form: SubmissionForm, playerId: string): SubmissionForm {
  if (form.attendees.includes(playerId)) {
    const drop = (x: string | null) => (x === playerId ? null : x)
    return {
      ...form,
      attendees: form.attendees.filter((p) => p !== playerId),
      baseEntries: form.baseEntries.filter((p) => p !== playerId),
      overrides: {},
      scoreboard: drop(form.scoreboard),
      scoresheets: form.scoresheets.map(drop),
      referees: form.referees.map(drop),
    }
  }
  return { ...form, attendees: [...form.attendees, playerId] }
}

export function toggleEntry(form: SubmissionForm, playerId: string): SubmissionForm {
  const baseEntries = form.baseEntries.includes(playerId)
    ? form.baseEntries.filter((p) => p !== playerId)
    : [...form.baseEntries, playerId]
  return { ...form, baseEntries, overrides: {} }
}

export function reorderEntries(form: SubmissionForm, from: number, to: number): SubmissionForm {
  const next = [...form.baseEntries]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved!)
  return { ...form, baseEntries: next, overrides: {} }
}

export function toggleExcluded(form: SubmissionForm, gameId: string, playerId: string): SubmissionForm {
  const cur = form.excluded[gameId] ?? []
  const next = cur.includes(playerId) ? cur.filter((p) => p !== playerId) : [...cur, playerId]
  return { ...form, excluded: { ...form.excluded, [gameId]: next }, overrides: {} }
}

export function setLineupOverride(
  form: SubmissionForm,
  gameId: string,
  quarter: number,
  ids: string[] | null,
): SubmissionForm {
  const overrides = { ...form.overrides }
  if (ids) overrides[`${gameId}:${quarter}`] = ids
  else delete overrides[`${gameId}:${quarter}`]
  return { ...form, overrides }
}

export interface DutyGames {
  recordGame: Game | undefined
  refereeGame: Game | undefined
}

export function toPayload(form: SubmissionForm, myGames: Game[], duty: DutyGames) {
  const derived = deriveGames(form, myGames)
  return {
    attendees: form.attendees,
    games: derived.map((d) => ({
      game_id: d.game.id,
      entries: d.entries,
      lineups: d.lineups.map((ids, i) => ({ quarter: i + 1, player_ids: ids })),
    })),
    record_assignments: duty.recordGame
      ? [
          ...(form.scoreboard
            ? [{ game_id: duty.recordGame.id, player_id: form.scoreboard, role: 'scoreboard' }]
            : []),
          ...form.scoresheets
            .filter((x): x is string => !!x)
            .map((p) => ({ game_id: duty.recordGame!.id, player_id: p, role: 'scoresheet' })),
        ]
      : [],
    referee_assignments: duty.refereeGame
      ? form.referees
          .filter((x): x is string => !!x)
          .map((p) => ({ game_id: duty.refereeGame!.id, player_id: p }))
      : [],
  }
}

/** 제출 전 화면 검사 (최종 판정은 서버) */
export function validateForSubmit(form: SubmissionForm, myGames: Game[], duty: DutyGames): string[] {
  const issues: string[] = []
  if (!form.attendees.length) issues.push('참석자를 고르세요')
  for (const d of deriveGames(form, myGames)) {
    if (d.entries.length < 5)
      issues.push(`${d.game.game_no}경기 엔트리가 5명 이상이어야 합니다 (현재 ${d.entries.length}명)`)
    d.lineups.forEach((l, i) => {
      if (d.entries.length >= 5 && l.length !== 5)
        issues.push(`${d.game.game_no}경기 ${i + 1}쿼터 출전 명단이 5명이 아닙니다`)
    })
  }
  if (duty.recordGame) {
    if (!form.scoreboard) issues.push('전광판 담당 1명을 고르세요')
    const sheets = form.scoresheets.filter(Boolean)
    if (sheets.length !== 2) issues.push('기록지 담당 2명을 고르세요')
    if (
      new Set([form.scoreboard, ...sheets].filter(Boolean)).size !==
      [form.scoreboard, ...sheets].filter(Boolean).length
    )
      issues.push('전광판·기록지 담당은 서로 다른 사람이어야 합니다')
  }
  if (duty.refereeGame) {
    const refs = form.referees.filter(Boolean)
    if (refs.length !== 3 || new Set(refs).size !== 3) issues.push('심판 담당 3명(서로 다른 사람)을 고르세요')
  }
  return issues
}
