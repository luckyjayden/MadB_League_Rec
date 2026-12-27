import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useAuth } from '@/app/AuthContext'
import { useDraftPicks, usePlayers, useRpc, useScheduleDetail, useSeasonBundle } from '@/application/queries'
import type { Player } from '@/application/types'
import { formatDeadline, formatKoreanDate, submissionWindowState } from '@/domain/deadline'
import { errorMessage } from '@/infrastructure/errors'
import {
  Badge,
  Button,
  Card,
  Dialog,
  ErrorState,
  Forbidden,
  InlineAlert,
  LoadingBlock,
  SelectField,
  cx,
} from '@/components/ui'
import { DoubleBadge, gameKindLabel, teamName, withTeamSuffix } from '@/components/game'
import { usePageHeader } from '@/components/pageHeader'
import {
  deriveGames,
  formFromDetail,
  playingGames,
  reorderEntries,
  setLineupOverride,
  toPayload,
  toggleAttendee,
  toggleEntry,
  toggleExcluded,
  validateForSubmit,
  type SubmissionForm,
} from './submissionForm'

export function SubmissionEditPage() {
  const { scheduleId } = useParams()
  const [params] = useSearchParams()
  const teamId = params.get('team')
  const { isAdmin, profile } = useAuth()
  const detail = useScheduleDetail(scheduleId)
  const bundle = useSeasonBundle(detail.data?.schedule.season_id)
  const draft = useDraftPicks(detail.data?.schedule.season_id)
  const players = usePlayers()

  if (detail.isLoading || bundle.isLoading || draft.isLoading || players.isLoading) return <LoadingBlock />
  if (detail.error || !detail.data) return <ErrorState error={detail.error} />
  if (!bundle.data || !teamId) return <ErrorState error="팀을 찾을 수 없습니다" />
  const team = bundle.data.teamById.get(teamId)
  if (!team) return <ErrorState error="팀을 찾을 수 없습니다" />
  const isCaptain =
    team.captain_player_id &&
    team.captain_player_id === profile?.player_id &&
    bundle.data.season.status === 'active'
  if (!isAdmin && !isCaptain) return <Forbidden message="자기 팀의 제출서만 작성할 수 있습니다." />

  return (
    <SubmissionEditor
      key={`${scheduleId}:${teamId}`}
      teamId={teamId}
      teamName={team.name}
      isAdmin={isAdmin}
      detail={detail.data}
      teams={bundle.data.teamById}
      roster={(draft.data ?? []).filter((d) => d.team_id === teamId).map((d) => d.player_id)}
      playerById={new Map((players.data ?? []).map((p) => [p.id, p]))}
    />
  )
}

function SubmissionEditor({
  teamId,
  teamName: myTeamName,
  isAdmin,
  detail,
  teams,
  roster,
  playerById,
}: {
  teamId: string
  teamName: string
  isAdmin: boolean
  detail: NonNullable<ReturnType<typeof useScheduleDetail>['data']>
  teams: Map<string, { name: string }>
  roster: string[]
  playerById: Map<string, Player>
}) {
  const [form, setForm] = useState<SubmissionForm>(() => formFromDetail(detail, teamId))
  const [editing, setEditing] = useState<{ gameId: string; quarter: number } | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [gameTab, setGameTab] = useState(0)
  const save = useRpc<{ p_schedule_id: string; p_team_id: string; p_payload: unknown; p_submit: boolean }>(
    'save_submission',
  )

  const schedule = detail.schedule
  const myGames = useMemo(() => playingGames(detail.games, teamId), [detail.games, teamId])
  const duty = useMemo(
    () => ({
      recordGame: detail.games.find((g) => g.record_team_id === teamId),
      refereeGame: detail.games.find((g) => g.referee_team_id === teamId),
    }),
    [detail.games, teamId],
  )
  const derived = useMemo(() => deriveGames(form, myGames), [form, myGames])
  const issues = useMemo(() => validateForSubmit(form, myGames, duty), [form, myGames, duty])
  const sub = detail.submissions.find((s) => s.team_id === teamId)
  const window = submissionWindowState(schedule.game_date)
  const locked = !isAdmin && !(window === 'open' || schedule.edit_unlocked)
  const started = myGames.some((g) => g.status !== 'scheduled')
  const name = (id: string) => playerById.get(id)?.name ?? '선수'
  const attendeesSorted = roster.filter((p) => form.attendees.includes(p))
  const benchAttendees = attendeesSorted.filter((p) => !form.baseEntries.includes(p))

  useEffect(() => {
    if (!saved) return
    const t = setTimeout(() => setSaved(null), 4000)
    return () => clearTimeout(t)
  }, [saved])

  // 모바일 상단 바: 뒤로 가기 + 제출서 이름 (디자인)
  usePageHeader({
    kind: 'back',
    title: `제출서 · ${withTeamSuffix(myTeamName)}`,
    sub: `${formatKoreanDate(schedule.game_date)} · ${
      schedule.kind === 'playoff' ? '플레이오프' : `${schedule.round}라운드 ${schedule.day_index}일차`
    }`,
    backTo: '/submit',
    backLabel: '제출서 목록으로',
  })

  const submit = (submitFinal: boolean) => {
    setSaved(null)
    save.mutate(
      {
        p_schedule_id: schedule.id,
        p_team_id: teamId,
        p_payload: toPayload(form, myGames, duty),
        p_submit: submitFinal,
      },
      {
        onSuccess: () =>
          setSaved(submitFinal || sub?.status === 'submitted' ? '제출했습니다.' : '임시 저장했습니다.'),
      },
    )
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    const from = form.baseEntries.indexOf(String(e.active.id))
    const to = form.baseEntries.indexOf(String(e.over.id))
    if (from >= 0 && to >= 0) setForm((f) => reorderEntries(f, from, to))
  }

  return (
    <div className="flex flex-col gap-3.5 pb-28">
      <div className="flex flex-col gap-2">
        <div className="hidden items-center gap-1 lg:flex">
          <Link
            to="/submit"
            aria-label="제출서 목록으로"
            className="-ml-2 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-brand-700 hover:bg-brand-50"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M15 5l-7 7 7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>
          <div className="min-w-0">
            <h1 className="text-base font-bold lg:text-xl lg:font-black">
              제출서 · {withTeamSuffix(myTeamName)}
            </h1>
            <p className="text-xs text-slate-500 lg:text-sm">
              {formatKoreanDate(schedule.game_date)} ·{' '}
              {schedule.kind === 'playoff'
                ? '플레이오프'
                : `${schedule.round}라운드 ${schedule.day_index}일차`}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-0.5 rounded-[14px] bg-accent-100 px-3.5 py-3 text-accent-950">
          <span className="text-xs">마감 {formatDeadline(new Date(schedule.submission_deadline_at))}</span>
          {/* 경기마다 끊어서 줄이 바뀌게 한다(좁은 화면에서 낱말 중간에 끊기지 않도록) */}
          <span className="flex flex-wrap gap-x-1.5 text-[15px] font-bold">
            <span className="whitespace-nowrap">{withTeamSuffix(myTeamName)} 경기:</span>
            {myGames.length
              ? myGames.map((g, i) => {
                  const mine = g.black_team_id === teamId ? 'black' : 'white'
                  const opp = mine === 'black' ? g.white_team_id : g.black_team_id
                  return (
                    <span key={g.id} className="whitespace-nowrap">
                      {i > 0 && '· '}
                      {gameKindLabel(g)} {mine === 'black' ? '블랙' : '화이트'} vs{' '}
                      {teamName(teams as never, opp)} ({g.quarters}Q)
                    </span>
                  )
                })
              : '없음'}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {sub?.status === 'submitted' ? (
            <Badge tone="green">제출 완료</Badge>
          ) : sub ? (
            <Badge tone="yellow">임시 저장</Badge>
          ) : (
            <Badge>미제출</Badge>
          )}
          {window === 'closed' &&
            (schedule.edit_unlocked ? (
              <Badge tone="yellow">마감 후 수정 허용</Badge>
            ) : (
              <Badge tone="red">마감</Badge>
            ))}
          {window === 'not_open' && <Badge>작성 기간 전</Badge>}
          {isAdmin && <Badge tone="blue">관리자 대리 작성</Badge>}
        </div>
      </div>

      {locked && (
        <InlineAlert tone="warn">
          {window === 'not_open'
            ? '아직 작성 기간이 아닙니다(경기 5일 전 월요일부터).'
            : '마감되었습니다. 수정이 필요하면 관리자에게 이 일정의 수정 권한을 요청하세요.'}
        </InlineAlert>
      )}
      {started && (
        <InlineAlert tone="warn">
          이미 시작한 경기가 있어 {isAdmin ? '관리자만' : ''} 수정할 수 있습니다.
        </InlineAlert>
      )}

      <fieldset disabled={locked || (started && !isAdmin)} className="flex flex-col gap-4">
        {/* 1. 참석자 */}
        <Card
          title="1 · 참석자"
          action={
            <span className="text-[13px] font-bold text-brand-700">{form.attendees.length}명 참석</span>
          }
        >
          <p className="mb-2 text-xs text-slate-500">당일 참석하는 팀원 전체를 고르세요.</p>
          <div className="flex flex-wrap gap-1.5">
            {roster.map((p) => {
              const on = form.attendees.includes(p)
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setForm((f) => toggleAttendee(f, p))}
                  className={cx(
                    'min-h-11 rounded-full border px-4 text-sm font-bold',
                    on
                      ? 'border-brand-700 bg-brand-700 text-white'
                      : 'border-slate-300 bg-white text-slate-500 hover:border-brand-500',
                  )}
                >
                  {on && '✓ '}
                  {name(p)}
                </button>
              )
            })}
          </div>
        </Card>

        {/* 2. 엔트리 */}
        <Card
          title="2 · 엔트리 순서"
          action={<span className="text-[13px] font-bold text-brand-700">{form.baseEntries.length}명</span>}
        >
          <p className="mb-2 text-xs text-slate-500">
            상자를 끌어 놓으면 순서가 바뀌어요. 번호 순서대로 쿼터마다 다음 5명이 들어가요. 참석했지만 뛰지
            않는 사람은 넣지 않습니다.
          </p>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={form.baseEntries} strategy={verticalListSortingStrategy}>
              <ol className="flex flex-col gap-1">
                {form.baseEntries.map((p, i) => (
                  <SortableEntry
                    key={p}
                    id={p}
                    index={i}
                    label={name(p)}
                    onRemove={() => setForm((f) => toggleEntry(f, p))}
                    onMove={(dir) =>
                      setForm((f) =>
                        reorderEntries(f, i, Math.max(0, Math.min(f.baseEntries.length - 1, i + dir))),
                      )
                    }
                  />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
          {benchAttendees.length > 0 && (
            <div className="mt-3">
              <p className="mb-1.5 text-xs text-slate-500">참석자 중 엔트리에 없는 선수 · 눌러서 추가</p>
              <div className="flex flex-wrap gap-1.5">
                {benchAttendees.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setForm((f) => toggleEntry(f, p))}
                    className="min-h-11 rounded-full border border-dashed border-brand-700 bg-white px-3 text-[13px] font-bold text-brand-700 hover:bg-brand-50"
                  >
                    + {name(p)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>

        {/* 3. 경기별 */}
        {derived.length > 0 &&
          (() => {
            const d = derived[Math.min(gameTab, derived.length - 1)]!
            const tabIdOf = (i: number) => `sub-game-tab-${i}`
            return (
              <Card title="3 · 경기별 쿼터 출전">
                <div role="tablist" aria-label="경기 선택" className="mb-2.5 flex gap-1.5">
                  {derived.map((x, i) => {
                    const opp = x.game.black_team_id === teamId ? x.game.white_team_id : x.game.black_team_id
                    const on = x.game.id === d.game.id
                    return (
                      <button
                        key={x.game.id}
                        id={tabIdOf(i)}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => setGameTab(i)}
                        className={cx(
                          'h-11 min-w-0 flex-1 truncate rounded-[10px] border px-2 text-sm font-bold',
                          on
                            ? 'border-brand-900 bg-brand-900 text-white'
                            : 'border-slate-300 bg-white text-slate-900 hover:border-brand-500',
                        )}
                      >
                        <span className="sr-only">{teamName(teams as never, opp)} 상대 </span>
                        {gameKindLabel(x.game)} · {x.game.quarters}쿼터
                      </button>
                    )
                  })}
                </div>
                <div
                  role="tabpanel"
                  aria-labelledby={tabIdOf(derived.indexOf(d))}
                  className="flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between text-[13px]">
                    <span>
                      이 경기 엔트리 <b>{d.entries.length}명</b>
                    </span>
                    {d.doublePoints ? (
                      <DoubleBadge />
                    ) : (
                      <span className="text-xs text-slate-500">9명부터 승점 2배</span>
                    )}
                  </div>
                  {form.baseEntries.length > 0 && (
                    <>
                      <span className="text-xs text-slate-500">
                        지각·조퇴로 이 경기에 못 뛰는 선수를 눌러 빼세요
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {form.baseEntries.map((p) => {
                          const out = (form.excluded[d.game.id] ?? []).includes(p)
                          return (
                            <button
                              key={p}
                              type="button"
                              aria-pressed={out}
                              aria-label={`${name(p)} ${out ? '빠짐' : '출전'}`}
                              onClick={() => setForm((f) => toggleExcluded(f, d.game.id, p))}
                              className={cx(
                                'min-h-11 rounded-lg border px-2.5 text-xs font-bold',
                                out
                                  ? 'border-slate-300 bg-slate-100 text-slate-500 line-through'
                                  : 'border-brand-700 bg-white text-brand-700',
                              )}
                            >
                              {out ? '' : `${d.entries.indexOf(p) + 1} `}
                              {name(p)}
                            </button>
                          )
                        })}
                      </div>
                    </>
                  )}
                  <div className="mt-1 flex flex-col gap-1.5">
                    {d.lineups.map((ids, qi) => (
                      <div
                        key={qi}
                        className="grid grid-cols-[34px_minmax(0,1fr)_auto] items-center gap-1.5"
                        aria-label={`${qi + 1}쿼터 출전 명단`}
                      >
                        <span className="text-[13px] font-black text-brand-900">
                          {qi + 1}Q
                          {d.edited[qi] && (
                            <span className="block text-[10px] font-bold text-accent-800">수정됨</span>
                          )}
                        </span>
                        {ids.length ? (
                          <div className="grid grid-cols-5 gap-1">
                            {ids.map((p) => (
                              <span
                                key={p}
                                className="flex min-w-0 flex-col rounded-lg bg-brand-50 px-0.5 py-1 text-center leading-tight"
                              >
                                <span className="tabular font-display text-[17px] font-bold text-brand-700">
                                  {d.entries.indexOf(p) + 1}
                                </span>
                                <span className="truncate text-[11px]">{name(p)}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[13px] text-slate-500">엔트리를 먼저 정하세요</span>
                        )}
                        {d.entries.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setEditing({ gameId: d.game.id, quarter: qi + 1 })}
                            aria-label={`${qi + 1}쿼터 출전 명단 수정`}
                            className="h-11 rounded-lg px-2 text-[13px] font-bold text-brand-700 hover:bg-brand-50"
                          >
                            수정
                          </button>
                        ) : (
                          <span />
                        )}
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">
                    두 번째 경기는 첫 경기 마지막 쿼터의 다음 번호부터 이어집니다. 연장 출전은 기록지에서
                    고릅니다.
                  </p>
                </div>
              </Card>
            )
          })()}

        {/* 4. 담당 */}
        {(duty.recordGame || duty.refereeGame) && (
          <Card title="4 · 기록·심판 담당">
            <div className="grid gap-4 sm:grid-cols-2">
              {duty.recordGame && (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-bold">
                    기록 담당 · {gameKindLabel(duty.recordGame)} (
                    {teamName(teams as never, duty.recordGame.black_team_id)} vs{' '}
                    {teamName(teams as never, duty.recordGame.white_team_id)})
                  </p>
                  <PersonSelect
                    label="전광판 1명"
                    value={form.scoreboard}
                    options={attendeesSorted}
                    name={name}
                    onChange={(v) => setForm((f) => ({ ...f, scoreboard: v }))}
                  />
                  {[0, 1].map((i) => (
                    <PersonSelect
                      key={i}
                      label={`기록지 ${i + 1}`}
                      value={form.scoresheets[i] ?? null}
                      options={attendeesSorted}
                      name={name}
                      onChange={(v) =>
                        setForm((f) => ({
                          ...f,
                          scoresheets: f.scoresheets.map((x, j) => (j === i ? v : x)),
                        }))
                      }
                    />
                  ))}
                </div>
              )}
              {duty.refereeGame && (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-bold">
                    심판 담당 · {gameKindLabel(duty.refereeGame)} (
                    {teamName(teams as never, duty.refereeGame.black_team_id)} vs{' '}
                    {teamName(teams as never, duty.refereeGame.white_team_id)})
                  </p>
                  {[0, 1, 2].map((i) => (
                    <PersonSelect
                      key={i}
                      label={`심판 ${i + 1}`}
                      value={form.referees[i] ?? null}
                      options={attendeesSorted}
                      name={name}
                      onChange={(v) =>
                        setForm((f) => ({ ...f, referees: f.referees.map((x, j) => (j === i ? v : x)) }))
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          </Card>
        )}
      </fieldset>

      {/* 하단 고정 저장 바 */}
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
          <div className="flex-1 text-sm">
            {save.error ? (
              <span className="text-red-700">{errorMessage(save.error)}</span>
            ) : saved ? (
              <span className="text-brand-700">{saved}</span>
            ) : issues.length ? (
              <span className="text-slate-600">
                제출 전 확인: {issues[0]}
                {issues.length > 1 ? ` 외 ${issues.length - 1}건` : ''}
              </span>
            ) : (
              <span className="text-brand-700">제출할 준비가 되었습니다.</span>
            )}
          </div>
          <div className="flex gap-2">
            {sub?.status !== 'submitted' && (
              <Button
                variant="secondary"
                disabled={locked}
                loading={save.isPending}
                onClick={() => submit(false)}
              >
                임시 저장
              </Button>
            )}
            <Button
              className="min-h-14 flex-1 rounded-[14px] text-[17px] sm:flex-none sm:px-8"
              disabled={locked || issues.length > 0}
              loading={save.isPending}
              onClick={() => submit(true)}
            >
              {sub?.status === 'submitted' ? '수정 제출' : '제출'}
            </Button>
          </div>
        </div>
      </div>

      {editing && (
        <QuarterEditDialog
          entries={derived.find((d) => d.game.id === editing.gameId)?.entries ?? []}
          current={derived.find((d) => d.game.id === editing.gameId)?.lineups[editing.quarter - 1] ?? []}
          edited={!!form.overrides[`${editing.gameId}:${editing.quarter}`]}
          quarter={editing.quarter}
          name={name}
          onClose={() => setEditing(null)}
          onSave={(ids) => {
            setForm((f) => setLineupOverride(f, editing.gameId, editing.quarter, ids))
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}

function SortableEntry({
  id,
  index,
  label,
  onRemove,
  onMove,
}: {
  id: string
  index: number
  label: string
  onRemove: () => void
  onMove: (dir: -1 | 1) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cx(
        'flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 pl-1',
        isDragging && 'z-10 border-brand-500 bg-white shadow-lg',
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`${label} 순서 끌기`}
        className="grid h-11 w-8 cursor-grab touch-none place-items-center"
      >
        <svg width="14" height="20" viewBox="0 0 14 20" aria-hidden="true" className="fill-slate-400">
          <circle cx="4" cy="4" r="1.6" />
          <circle cx="10" cy="4" r="1.6" />
          <circle cx="4" cy="10" r="1.6" />
          <circle cx="10" cy="10" r="1.6" />
          <circle cx="4" cy="16" r="1.6" />
          <circle cx="10" cy="16" r="1.6" />
        </svg>
      </button>
      <span className="tabular w-6 text-center font-display text-xl font-bold text-brand-700">
        {index + 1}
      </span>
      <span className="flex-1 text-sm font-bold">{label}</span>
      <button
        type="button"
        onClick={() => onMove(-1)}
        aria-label={`${label} 위로`}
        className="h-11 w-9 rounded-lg text-slate-500 hover:bg-slate-100"
      >
        ↑
      </button>
      <button
        type="button"
        onClick={() => onMove(1)}
        aria-label={`${label} 아래로`}
        className="h-11 w-9 rounded-lg text-slate-500 hover:bg-slate-100"
      >
        ↓
      </button>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${label} 엔트리에서 빼기`}
        className="h-11 w-11 rounded-lg text-lg text-slate-500 hover:bg-slate-100"
      >
        ×
      </button>
    </li>
  )
}

function PersonSelect({
  label,
  value,
  options,
  name,
  onChange,
}: {
  label: string
  value: string | null
  options: string[]
  name: (id: string) => string
  onChange: (v: string | null) => void
}) {
  return (
    <SelectField label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">선택 안 함</option>
      {options.map((p) => (
        <option key={p} value={p}>
          {name(p)}
        </option>
      ))}
    </SelectField>
  )
}

function QuarterEditDialog({
  entries,
  current,
  edited,
  quarter,
  name,
  onClose,
  onSave,
}: {
  entries: string[]
  current: string[]
  edited: boolean
  quarter: number
  name: (id: string) => string
  onClose: () => void
  onSave: (ids: string[] | null) => void
}) {
  const [picked, setPicked] = useState(current)
  return (
    <Dialog
      open
      title={`${quarter}쿼터 출전 명단`}
      onClose={onClose}
      footer={
        <>
          {edited && (
            <Button variant="ghost" onClick={() => onSave(null)}>
              자동 명단으로 되돌리기
            </Button>
          )}
          <Button onClick={() => onSave(picked)} disabled={picked.length !== Math.min(5, entries.length)}>
            저장 ({picked.length}/5)
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        {entries.map((p, i) => {
          const on = picked.includes(p)
          return (
            <button
              key={p}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setPicked((x) => (on ? x.filter((y) => y !== p) : x.length >= 5 ? x : [...x, p]))
              }
              className={cx(
                'min-h-11 rounded-xl px-2 text-sm font-semibold ring-1',
                on ? 'bg-brand-700 text-white ring-brand-800' : 'bg-white ring-slate-300',
              )}
            >
              {i + 1}. {name(p)}
            </button>
          )
        })}
      </div>
    </Dialog>
  )
}
