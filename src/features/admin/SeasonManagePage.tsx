import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useDraftPicks, usePlayers, useRpc, useSeasonBundle, type SeasonBundle } from '@/application/queries'
import type { Game, Schedule, Team } from '@/application/types'
import {
  applySideSwaps,
  buildSeasonSchedule,
  previewSeasonSchedule,
  requiredScheduleCount,
  swapKey,
  type ScheduleInput,
} from '@/domain/schedule'
import { formatDeadline, formatKoreanDate } from '@/domain/deadline'
import { errorMessage } from '@/infrastructure/errors'
import {
  Badge,
  Button,
  Card,
  cx,
  Dialog,
  ErrorState,
  InlineAlert,
  LoadingBlock,
  PageTitle,
  SelectField,
  TextField,
} from '@/components/ui'
import { GameStatusBadge, gameKindLabel, teamName } from '@/components/game'
import { usePageHeader } from '@/components/pageHeader'
import { AdminGuard } from './AdminPages'
import { DraftBoard, type DraftState } from './DraftBoard'
import { SaturdayCalendar } from './SaturdayCalendar'
import { StepNav } from './StepNav'
import { CREATE_STEPS, SETTINGS_TABS } from './steps'

type CreateStep = (typeof CREATE_STEPS)[number]['key']
type SettingsTab = (typeof SETTINGS_TABS)[number]['key']

/**
 * 준비 중(setup) 리그는 생성 과정(기본 정보 → 드래프트 → 일정)을 보여 주고,
 * 일정을 만들어 생성이 끝난 리그는 리그 설정 화면을 보여 준다.
 */
export function SeasonManagePage() {
  const { seasonId } = useParams()
  const bundle = useSeasonBundle(seasonId)

  return (
    <AdminGuard>
      {bundle.isLoading ? (
        <LoadingBlock />
      ) : bundle.error || !bundle.data ? (
        <ErrorState error={bundle.error ?? '리그를 찾을 수 없습니다'} />
      ) : bundle.data.season.status === 'setup' ? (
        <SeasonCreateFlow bundle={bundle.data} />
      ) : (
        <SeasonSettings bundle={bundle.data} />
      )}
    </AdminGuard>
  )
}

// ── 리그 생성 과정 (2·3단계) ─────────────────────────────────────
function SeasonCreateFlow({ bundle }: { bundle: SeasonBundle }) {
  const [params, setParams] = useSearchParams()
  const step = (CREATE_STEPS.find((t) => t.key === params.get('step'))?.key ?? 'draft') as CreateStep
  const go = (key: string) => setParams({ step: key })
  usePageHeader({ kind: 'admin', title: '리그 생성' })
  return (
    <>
      <h1 className="sr-only">새 리그 만들기 · {bundle.season.name}</h1>
      <div className="flex flex-wrap items-start justify-between gap-x-4">
        <StepNav steps={CREATE_STEPS} current={step} onSelect={go} />
        <p className="mb-5 flex min-h-11 flex-col justify-center text-[13px] text-slate-500 sm:flex-row sm:items-center sm:gap-1.5">
          <b className="text-brand-900">{bundle.season.name}</b>
          <span>일정까지 정하면 리그가 생성됩니다</span>
        </p>
      </div>
      {step === 'teams' && (
        <div className="flex flex-col gap-4">
          <TeamsTab bundle={bundle} />
          <StepFooter
            onPrev={null}
            hint="팀명과 주장을 확인하세요"
            next={<Button onClick={() => go('draft')}>다음</Button>}
          />
        </div>
      )}
      {step === 'draft' && (
        <DraftTab bundle={bundle} onDone={() => go('schedule')} onPrev={() => go('teams')} />
      )}
      {step === 'schedule' && <ScheduleCreator bundle={bundle} onPrev={() => go('draft')} />}
    </>
  )
}

function StepFooter({
  onPrev,
  hint,
  next,
}: {
  onPrev: (() => void) | null
  hint?: string
  next?: ReactNode
}) {
  return (
    <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 sm:grid-cols-[auto_1fr_auto]">
      {/* 좁은 화면: 안내를 윗줄에, 이전·다음을 아랫줄 양 끝에 둔다 */}
      {hint && (
        <span className="col-span-2 text-center text-[13px] text-slate-500 sm:order-2 sm:col-span-1">
          {hint}
        </span>
      )}
      <Button
        variant="secondary"
        className="justify-self-start sm:order-1"
        disabled={!onPrev}
        onClick={() => onPrev?.()}
      >
        이전
      </Button>
      <span className="justify-self-end sm:order-3">{next}</span>
    </div>
  )
}

// ── 리그 설정 (생성 완료 후) ─────────────────────────────────────
function SeasonSettings({ bundle }: { bundle: SeasonBundle }) {
  const [params, setParams] = useSearchParams()
  const tab = (SETTINGS_TABS.find((t) => t.key === params.get('tab'))?.key ?? 'schedule') as SettingsTab
  return (
    <>
      <Link to="/admin/seasons" className="text-sm text-brand-700">
        ← 시즌 목록
      </Link>
      <PageTitle sub={bundle.season.name}>리그 설정</PageTitle>
      <div role="tablist" aria-label="리그 설정 항목" className="mb-5 flex flex-wrap gap-1.5">
        {SETTINGS_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={t.key === tab}
            onClick={() => setParams({ tab: t.key })}
            className={cx(
              'min-h-11 rounded-full border px-4 text-sm font-bold',
              t.key === tab
                ? 'border-brand-700 bg-brand-700 text-white'
                : 'border-slate-300 bg-white text-slate-900 hover:border-brand-500',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'schedule' && <ScheduleManager bundle={bundle} />}
      {tab === 'teams' && <TeamsTab bundle={bundle} />}
      {tab === 'draft' && <DraftTab bundle={bundle} />}
      {tab === 'forfeit' && <ForfeitSettings bundle={bundle} />}
    </>
  )
}

// ── 팀·주장 ─────────────────────────────────────────────────────
function TeamsTab({ bundle }: { bundle: SeasonBundle }) {
  const draft = useDraftPicks(bundle.season.id)
  const players = usePlayers()
  const update = useRpc<{ p_team_id: string; p_name: string; p_captain_player_id: string | null }>(
    'admin_update_team',
  )
  const name = (id: string) => players.data?.find((p) => p.id === id)?.name ?? ''
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {bundle.teams.map((t) => (
        <TeamEditor
          key={t.id}
          team={t}
          rosterIds={(draft.data ?? []).filter((d) => d.team_id === t.id).map((d) => d.player_id)}
          name={name}
          onSave={(n, c) => update.mutate({ p_team_id: t.id, p_name: n, p_captain_player_id: c })}
          saving={update.isPending}
        />
      ))}
      {update.error && <InlineAlert>{errorMessage(update.error)}</InlineAlert>}
    </div>
  )
}

function TeamEditor({
  team,
  rosterIds,
  name,
  onSave,
  saving,
}: {
  team: Team
  rosterIds: string[]
  name: (id: string) => string
  onSave: (n: string, c: string | null) => void
  saving: boolean
}) {
  const [n, setN] = useState(team.name)
  const [c, setC] = useState(team.captain_player_id ?? '')
  return (
    <Card title={`${team.slot} 슬롯`}>
      <div className="flex flex-col gap-2">
        <TextField label="팀명" value={n} onChange={(e) => setN(e.target.value)} />
        <SelectField label="주장 (팀 소속 선수)" value={c} onChange={(e) => setC(e.target.value)}>
          <option value="">없음</option>
          {rosterIds.map((id) => (
            <option key={id} value={id}>
              {name(id)}
            </option>
          ))}
        </SelectField>
        <div>
          <Button size="sm" loading={saving} onClick={() => onSave(n, c || null)}>
            저장
          </Button>
        </div>
      </div>
    </Card>
  )
}

// ── 드래프트 ───────────────────────────────────────────────────
function DraftTab({
  bundle,
  onDone,
  onPrev,
}: {
  bundle: SeasonBundle
  /** 생성 과정이면 저장 후 다음 단계로 */
  onDone?: () => void
  onPrev?: () => void
}) {
  const draft = useDraftPicks(bundle.season.id)
  const players = usePlayers()
  const save = useRpc<{ p_season_id: string; p_picks: unknown }>('admin_save_draft')
  const initial = useMemo<DraftState>(() => {
    const s: DraftState = {}
    for (const t of bundle.teams)
      s[t.id] = (draft.data ?? [])
        .filter((d) => d.team_id === t.id)
        .sort((a, b) => a.pick_order - b.pick_order)
        .map((d) => d.player_id)
    return s
  }, [bundle.teams, draft.data])
  if (draft.isLoading || players.isLoading) return <LoadingBlock />
  return (
    <div className="flex flex-col gap-4">
      <Card title={onDone ? '2 · 팀 드래프트 기록' : '팀 드래프트 기록'}>
        <p className="-mt-1 mb-3 text-[13px] text-slate-500">
          아래 선수 칩을 끌어 팀 열에 놓거나, 입력칸에 이름을 쓰고 Enter를 누르세요. 한 줄을 채우면 다음 줄이
          생겨요.
        </p>
        <DraftBoard
          key={draft.dataUpdatedAt}
          teams={bundle.teams}
          players={players.data ?? []}
          initial={initial}
          saving={save.isPending}
          error={save.error ? errorMessage(save.error) : null}
          onSave={(state) =>
            save.mutate(
              {
                p_season_id: bundle.season.id,
                p_picks: bundle.teams.flatMap((t) =>
                  (state[t.id] ?? []).map((pid) => ({ team_id: t.id, player_id: pid })),
                ),
              },
              { onSuccess: onDone },
            )
          }
        />
        {!onDone && save.isSuccess && <InlineAlert tone="success">저장했습니다.</InlineAlert>}
      </Card>
      {onPrev && <StepFooter onPrev={onPrev} hint="드래프트를 저장하면 일정 단계로 넘어가요" />}
    </div>
  )
}

// ── 일정 만들기 (생성 3단계) ─────────────────────────────────────
const SHORT_WEEKDAY = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))} (토)`

function addDays(iso: string, days: number) {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function ScheduleCreator({ bundle, onPrev }: { bundle: SeasonBundle; onPrev: () => void }) {
  const navigate = useNavigate()
  const create = useRpc<{ p_season_id: string; p_items: ScheduleInput[] }>('admin_create_schedules')
  const [dates, setDates] = useState<string[]>([])
  const [venue, setVenue] = useState('')
  const [swaps, setSwaps] = useState<ReadonlySet<string>>(new Set())
  const gpt = bundle.season.games_per_team
  const need = requiredScheduleCount(gpt)
  const preview = useMemo(() => applySideSwaps(previewSeasonSchedule(dates, gpt), swaps), [dates, gpt, swaps])
  const full = dates.length === need.total
  const slotName = (slot: string | null) => bundle.teams.find((t) => t.slot === slot)?.name ?? '미정'
  const toggleSwap = (key: string) =>
    setSwaps((s) => {
      const n = new Set(s)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })
  const fillBiweekly = () => {
    const first = [...dates].sort()[0]
    if (first) setDates(Array.from({ length: need.total }, (_, i) => addDays(first, 14 * i)))
  }
  const finish = () =>
    create.mutate(
      {
        p_season_id: bundle.season.id,
        p_items: applySideSwaps(buildSeasonSchedule(dates, gpt, venue || null), swaps),
      },
      { onSuccess: () => navigate('/') },
    )

  return (
    <div className="flex flex-col gap-4">
      <Card title="3 · 리그 일정">
        <p className="-mt-1 mb-4 text-[13px] text-slate-500">
          달력에서 토요일을 고르면 라운드 대진 템플릿대로 매치업이 채워져요. 생성한 뒤에도 리그 설정에서
          수정할 수 있어요.
        </p>
        <div className="mb-5 flex flex-wrap gap-3 text-sm">
          <span className="flex items-center gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5">
            <span className="text-slate-500">팀당 경기 수</span>
            <b className="tabular font-display text-xl">{gpt}</b>
          </span>
          <span className="flex items-center gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5">
            <span className="text-slate-500">구성</span>
            <b>{bundle.season.rounds}라운드 + 플레이오프</b>
          </span>
          <span className="flex flex-wrap items-center gap-x-2 rounded-xl bg-accent-100 px-3.5 py-2.5 text-accent-950">
            <span className="whitespace-nowrap">필요한 일정</span>
            <b className="whitespace-nowrap">
              정규 {need.regular}회 + 플레이오프 1회 = {need.total}회
            </b>
          </span>
        </div>
        <div className="flex flex-wrap items-start gap-5">
          <div className="flex min-w-[300px] flex-[0_1_360px] flex-col gap-2.5">
            <SaturdayCalendar selected={dates} max={need.total} onChange={setDates} />
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={!dates.length}
                onClick={fillBiweekly}
                className="h-9 rounded-lg border border-brand-700 bg-white px-2.5 text-xs font-bold text-brand-700 hover:bg-brand-50 disabled:border-slate-300 disabled:text-slate-400"
              >
                첫 날짜부터 격주로 채우기
              </button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!dates.length}
                onClick={() => {
                  setDates([])
                  setSwaps(new Set())
                }}
              >
                비우기
              </Button>
            </div>
            <TextField label="장소 (선택)" value={venue} onChange={(e) => setVenue(e.target.value)} />
          </div>
          <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-2.5">
            <h3 className="text-sm font-black">
              매치업 미리보기{' '}
              <span className="text-xs font-normal text-slate-500">· 앞 팀이 블랙 · ⇄ 로 편 바꾸기</span>
            </h3>
            {preview.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-[13px] text-slate-500">
                달력에서 첫 토요일을 고르세요
              </p>
            ) : (
              <ol className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(220px,1fr))]">
                {preview.map((s) => (
                  <li
                    key={s.seq}
                    aria-label={`${formatKoreanDate(s.game_date)} 일정`}
                    className={cx(
                      'flex flex-col gap-1.5 rounded-xl p-3',
                      s.kind === 'playoff' ? 'bg-accent-100' : 'border border-slate-200 bg-slate-50',
                    )}
                  >
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm font-black">{SHORT_WEEKDAY(s.game_date)}</span>
                      <span className="text-xs font-bold text-brand-700">
                        {s.kind === 'playoff' ? '플레이오프' : `${s.round}라운드 ${s.day_index}일차`}
                      </span>
                    </div>
                    {s.kind === 'playoff'
                      ? (
                          [
                            ['4강 1', '1위 vs 4위'],
                            ['4강 2', '3위 vs 2위'],
                            ['결승', '4강 승자끼리'],
                          ] as const
                        ).map(([label, text]) => (
                          <div
                            key={label}
                            className="grid grid-cols-[44px_minmax(0,1fr)] items-center text-[13px]"
                          >
                            <span className="text-slate-500">{label}</span>
                            <span className="font-bold">{text}</span>
                          </div>
                        ))
                      : s.games.map((g) => {
                          const key = swapKey(s.seq, g.game_no)
                          return (
                            <div
                              key={g.game_no}
                              className="grid grid-cols-[44px_minmax(0,1fr)_36px] items-center text-[13px]"
                            >
                              <span className="text-slate-500">{g.game_no}경기</span>
                              <span className="font-bold">
                                {slotName(g.black)} vs {slotName(g.white)} · {g.quarters}Q
                              </span>
                              <button
                                type="button"
                                aria-label={`${SHORT_WEEKDAY(s.game_date)} ${g.game_no}경기 블랙·화이트 바꾸기`}
                                aria-pressed={swaps.has(key)}
                                onClick={() => toggleSwap(key)}
                                className={cx(
                                  'h-9 w-9 rounded-md text-sm text-brand-700',
                                  swaps.has(key) ? 'bg-brand-50 ring-1 ring-brand-500' : 'bg-slate-100',
                                )}
                              >
                                ⇄
                              </button>
                            </div>
                          )
                        })}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </Card>
      {create.error && <InlineAlert>{errorMessage(create.error)}</InlineAlert>}
      <StepFooter
        onPrev={onPrev}
        hint={full ? '일정이 모두 채워졌어요' : `일정 ${need.total - dates.length}회를 더 고르세요`}
        next={
          <Button disabled={!full} loading={create.isPending} onClick={finish}>
            리그 생성 완료
          </Button>
        }
      />
    </div>
  )
}

// ── 리그 설정: 일정·대진 ─────────────────────────────────────────
function ScheduleManager({ bundle }: { bundle: SeasonBundle }) {
  const unlock = useRpc<{ p_schedule_id: string; p_unlocked: boolean }>('admin_set_schedule_unlock')
  const fill = useRpc<{ p_season_id: string; p_force: boolean }, { tied_rank: boolean }>(
    'admin_fill_playoffs',
  )
  const [editSchedule, setEditSchedule] = useState<Schedule | null>(null)
  const [editGame, setEditGame] = useState<Game | null>(null)
  const err = unlock.error ?? fill.error
  const regularLeft = bundle.games.filter((g) => {
    const s = bundle.schedules.find((x) => x.id === g.schedule_id)
    return s?.kind === 'regular' && g.status !== 'finalized' && g.status !== 'forfeit'
  }).length

  return (
    <div className="flex flex-col gap-3">
      {err && <InlineAlert>{errorMessage(err)}</InlineAlert>}
      {bundle.schedules.map((s) => {
        const games = bundle.games.filter((g) => g.schedule_id === s.id)
        return (
          <Card
            key={s.id}
            title={
              <span className="flex flex-wrap items-center gap-2">
                {formatKoreanDate(s.game_date)}
                <Badge tone={s.kind === 'playoff' ? 'yellow' : 'slate'}>
                  {s.kind === 'playoff' ? '플레이오프' : `${s.round}R ${s.day_index}일차`}
                </Badge>
                {s.edit_unlocked && <Badge tone="yellow">마감 후 수정 허용 중</Badge>}
              </span>
            }
            action={
              <Button variant="ghost" size="sm" onClick={() => setEditSchedule(s)}>
                날짜·장소
              </Button>
            }
          >
            <p className="mb-2 text-xs text-slate-500">
              제출 마감 {formatDeadline(new Date(s.submission_deadline_at))} {s.venue && `· ${s.venue}`}
            </p>
            <ul className="mb-3 grid gap-1.5 sm:grid-cols-2">
              {games.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => setEditGame(g)}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-1.5 text-left text-sm hover:bg-slate-100"
                  >
                    <span>
                      <b>{gameKindLabel(g)}</b> {teamName(bundle.teamById, g.black_team_id)} vs{' '}
                      {teamName(bundle.teamById, g.white_team_id)}
                      <span className="block text-xs text-slate-500">
                        {g.quarters}Q · 기록 {teamName(bundle.teamById, g.record_team_id)} · 심판{' '}
                        {teamName(bundle.teamById, g.referee_team_id)}
                      </span>
                    </span>
                    <GameStatusBadge status={g.status} />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button
                variant={s.edit_unlocked ? 'accent' : 'secondary'}
                size="sm"
                loading={unlock.isPending}
                onClick={() => unlock.mutate({ p_schedule_id: s.id, p_unlocked: !s.edit_unlocked })}
              >
                {s.edit_unlocked ? '마감 후 수정 권한 닫기' : '마감 후 수정 권한 열기'}
              </Button>
              {s.kind === 'playoff' && (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={fill.isPending}
                  onClick={() => fill.mutate({ p_season_id: bundle.season.id, p_force: regularLeft > 0 })}
                >
                  순위로 4강 대진 채우기{regularLeft > 0 && ' (강제)'}
                </Button>
              )}
            </div>
            {s.kind === 'playoff' && regularLeft > 0 && (
              <p className="text-xs text-slate-500">
                정규 경기가 {regularLeft}경기 남았습니다. 지금 채우면 현재 순위로 강제로 정합니다.
              </p>
            )}
            {s.kind === 'playoff' && fill.data?.tied_rank && (
              <InlineAlert tone="warn">
                승점·득실차가 같은 팀이 있어 슬롯 순서로 정했습니다. 필요하면 경기를 눌러 수정하세요.
              </InlineAlert>
            )}
          </Card>
        )
      })}
      {editSchedule && <ScheduleEditDialog schedule={editSchedule} onClose={() => setEditSchedule(null)} />}
      {editGame && <GameEditDialog game={editGame} bundle={bundle} onClose={() => setEditGame(null)} />}
    </div>
  )
}

function ScheduleEditDialog({ schedule, onClose }: { schedule: Schedule; onClose: () => void }) {
  const update = useRpc<{ p_schedule_id: string; p_game_date: string; p_venue: string }>(
    'admin_update_schedule',
  )
  const [date, setDate] = useState(schedule.game_date)
  const [venue, setVenue] = useState(schedule.venue ?? '')
  return (
    <Dialog
      open
      title="일정 수정"
      onClose={onClose}
      footer={
        <Button
          loading={update.isPending}
          onClick={() =>
            update.mutate(
              { p_schedule_id: schedule.id, p_game_date: date, p_venue: venue },
              { onSuccess: onClose },
            )
          }
        >
          저장
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <TextField
          label="날짜"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          hint="제출 기간(D-5 ~ D-2)이 새 날짜 기준으로 다시 계산됩니다."
        />
        <TextField label="장소" value={venue} onChange={(e) => setVenue(e.target.value)} />
        {update.error && <InlineAlert>{errorMessage(update.error)}</InlineAlert>}
      </div>
    </Dialog>
  )
}

function GameEditDialog({
  game,
  bundle,
  onClose,
}: {
  game: Game
  bundle: SeasonBundle
  onClose: () => void
}) {
  const update = useRpc<{
    p_game_id: string
    p_black: string | null
    p_white: string | null
    p_record: string | null
    p_referee: string | null
    p_quarters: number
  }>('admin_update_game')
  const forfeit = useRpc<{ p_game_id: string; p_black: boolean; p_white: boolean }>('admin_set_game_forfeit')
  const [v, setV] = useState({
    black: game.black_team_id ?? '',
    white: game.white_team_id ?? '',
    record: game.record_team_id ?? '',
    referee: game.referee_team_id ?? '',
    quarters: game.quarters,
  })
  const [bf, setBf] = useState(game.black_forfeit)
  const [wf, setWf] = useState(game.white_forfeit)
  const editable = game.status === 'scheduled'
  const teamSelect = (label: string, key: 'black' | 'white' | 'record' | 'referee') => (
    <SelectField
      label={label}
      value={v[key]}
      disabled={!editable}
      onChange={(e) => setV((x) => ({ ...x, [key]: e.target.value }))}
    >
      <option value="">미정</option>
      {bundle.teams.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </SelectField>
  )
  const err = update.error ?? forfeit.error
  return (
    <Dialog open title={`${gameKindLabel(game)} 수정`} onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        {teamSelect('블랙', 'black')}
        {teamSelect('화이트', 'white')}
        {teamSelect('기록 담당 팀', 'record')}
        {teamSelect('심판 담당 팀', 'referee')}
        <SelectField
          label="쿼터 수"
          value={String(v.quarters)}
          disabled={!editable}
          onChange={(e) => setV((x) => ({ ...x, quarters: Number(e.target.value) }))}
        >
          <option value="4">4쿼터</option>
          <option value="2">2쿼터</option>
        </SelectField>
      </div>
      {!editable && (
        <p className="mt-2 text-sm text-slate-500">예정 상태의 경기만 대진을 바꿀 수 있습니다.</p>
      )}
      {editable && (
        <div className="mt-3">
          <Button
            loading={update.isPending}
            onClick={() =>
              update.mutate(
                {
                  p_game_id: game.id,
                  p_black: v.black || null,
                  p_white: v.white || null,
                  p_record: v.record || null,
                  p_referee: v.referee || null,
                  p_quarters: v.quarters,
                },
                { onSuccess: onClose },
              )
            }
          >
            대진 저장
          </Button>
        </div>
      )}
      <div className="mt-5 rounded-xl bg-accent-50 p-3 ring-1 ring-accent-200">
        <p className="mb-2 text-sm font-bold">몰수 처리</p>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={bf}
              onChange={(e) => setBf(e.target.checked)}
            />{' '}
            블랙 {teamName(bundle.teamById, game.black_team_id)} 몰수
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={wf}
              onChange={(e) => setWf(e.target.checked)}
            />{' '}
            화이트 {teamName(bundle.teamById, game.white_team_id)} 몰수
          </label>
        </div>
        <p className="mb-2 text-xs text-slate-500">
          몰수 팀은 승점 {bundle.season.forfeit_points}·득점 {bundle.season.forfeit_score}·실점{' '}
          {bundle.season.forfeit_conceded}, 상대는 승리 승점만 받습니다. 기록이 있는 경기는 몰수로 바꿀 수
          없습니다.
        </p>
        <Button
          variant="secondary"
          size="sm"
          loading={forfeit.isPending}
          onClick={() =>
            forfeit.mutate({ p_game_id: game.id, p_black: bf, p_white: wf }, { onSuccess: onClose })
          }
        >
          {bf || wf ? '몰수 적용' : '몰수 해제'}
        </Button>
      </div>
      {err && (
        <div className="mt-2">
          <InlineAlert>{errorMessage(err)}</InlineAlert>
        </div>
      )}
    </Dialog>
  )
}

// ── 리그 설정: 몰수 처리 값 (생성 때는 기본값을 쓴다) ─────────────
function ForfeitSettings({ bundle }: { bundle: SeasonBundle }) {
  const save = useRpc<{ p_season_id: string; p_points: number; p_score: number; p_conceded: number }>(
    'admin_update_forfeit_settings',
  )
  const [v, setV] = useState({
    points: bundle.season.forfeit_points,
    score: bundle.season.forfeit_score,
    conceded: bundle.season.forfeit_conceded,
  })
  return (
    <Card title="몰수 처리 값">
      <p className="mb-3 text-sm text-slate-600">
        경기 당일까지 제출서를 내지 않은 팀의 경기에 적용됩니다. 상대 팀은 승리 승점만 받고 득실차·개인
        기록에는 반영하지 않습니다.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField
          label="승점"
          type="number"
          min={0}
          value={v.points}
          onChange={(e) => setV((x) => ({ ...x, points: Number(e.target.value) }))}
        />
        <TextField
          label="득점"
          type="number"
          min={0}
          value={v.score}
          onChange={(e) => setV((x) => ({ ...x, score: Number(e.target.value) }))}
        />
        <TextField
          label="실점"
          type="number"
          min={0}
          value={v.conceded}
          onChange={(e) => setV((x) => ({ ...x, conceded: Number(e.target.value) }))}
        />
      </div>
      {save.error && <InlineAlert>{errorMessage(save.error)}</InlineAlert>}
      {save.isSuccess && <InlineAlert tone="success">저장했습니다.</InlineAlert>}
      <div className="mt-3">
        <Button
          loading={save.isPending}
          onClick={() =>
            save.mutate({
              p_season_id: bundle.season.id,
              p_points: v.points,
              p_score: v.score,
              p_conceded: v.conceded,
            })
          }
        >
          저장
        </Button>
      </div>
    </Card>
  )
}
