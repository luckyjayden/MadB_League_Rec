import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useDraftPicks, usePlayers, useRpc, useSeasonBundle, type SeasonBundle } from '@/application/queries'
import type { Game, Schedule, Team } from '@/application/types'
import { buildSeasonSchedule, requiredScheduleCount, type ScheduleInput } from '@/domain/schedule'
import { formatDeadline, formatKoreanDate } from '@/domain/deadline'
import { errorMessage } from '@/infrastructure/errors'
import {
  Badge,
  Button,
  Card,
  Dialog,
  ErrorState,
  InlineAlert,
  LoadingBlock,
  PageTitle,
  SelectField,
  TextField,
  cx,
} from '@/components/ui'
import { GameStatusBadge, gameKindLabel, teamName } from '@/components/game'
import { AdminGuard } from './AdminPages'
import { DraftBoard, type DraftState } from './DraftBoard'
import { SaturdayCalendar } from './SaturdayCalendar'

const TABS = [
  { key: 'teams', label: '팀·주장' },
  { key: 'draft', label: '드래프트' },
  { key: 'schedule', label: '일정·대진' },
  { key: 'settings', label: '설정' },
] as const
type TabKey = (typeof TABS)[number]['key']

export function SeasonManagePage() {
  const { seasonId } = useParams()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find((t) => t.key === params.get('tab'))?.key ?? 'schedule') as TabKey
  const bundle = useSeasonBundle(seasonId)

  return (
    <AdminGuard>
      {bundle.isLoading ? (
        <LoadingBlock />
      ) : bundle.error || !bundle.data ? (
        <ErrorState error={bundle.error ?? '리그를 찾을 수 없습니다'} />
      ) : (
        <>
          <Link to="/admin/seasons" className="text-sm text-brand-700">
            ← 시즌 목록
          </Link>
          <PageTitle
            sub={
              bundle.data.season.status === 'setup'
                ? '준비 중 — 드래프트와 일정을 마치면 진행 중으로 바뀝니다'
                : undefined
            }
          >
            {bundle.data.season.name}
          </PageTitle>
          <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto">
            {TABS.map((t) => (
              <button
                key={t.key}
                role="tab"
                type="button"
                aria-selected={tab === t.key}
                onClick={() => setParams({ tab: t.key })}
                className={cx(
                  'min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold',
                  tab === t.key ? 'bg-brand-700 text-white' : 'bg-white ring-1 ring-slate-200',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === 'teams' && <TeamsTab bundle={bundle.data} />}
          {tab === 'draft' && <DraftTab bundle={bundle.data} onDone={() => setParams({ tab: 'schedule' })} />}
          {tab === 'schedule' && <ScheduleTab bundle={bundle.data} />}
          {tab === 'settings' && <SettingsTab bundle={bundle.data} />}
        </>
      )}
    </AdminGuard>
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
function DraftTab({ bundle, onDone }: { bundle: SeasonBundle; onDone: () => void }) {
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
    <Card title="2단계 · 팀 드래프트 기록">
      <p className="mb-3 text-sm text-slate-500">입력칸에 이름을 쳐도 되고, 아래 칩을 끌어 놓아도 됩니다.</p>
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
    </Card>
  )
}

// ── 일정·대진 ──────────────────────────────────────────────────
function ScheduleTab({ bundle }: { bundle: SeasonBundle }) {
  if (bundle.schedules.length === 0) return <ScheduleCreator bundle={bundle} />
  return <ScheduleManager bundle={bundle} />
}

function ScheduleCreator({ bundle }: { bundle: SeasonBundle }) {
  const create = useRpc<{ p_season_id: string; p_items: ScheduleInput[] }>('admin_create_schedules')
  const [dates, setDates] = useState<string[]>([])
  const [venue, setVenue] = useState('')
  const need = requiredScheduleCount(bundle.season.games_per_team)
  const preview = useMemo(() => {
    try {
      return dates.length === need.total
        ? buildSeasonSchedule(dates, bundle.season.games_per_team, venue || null)
        : null
    } catch {
      return null
    }
  }, [dates, need.total, bundle.season.games_per_team, venue])
  const slotName = (slot: string | null) => bundle.teams.find((t) => t.slot === slot)?.name ?? '미정'

  return (
    <div className="flex flex-col gap-4">
      <Card title="3단계 · 리그 일정">
        <p className="mb-3 text-sm text-slate-600">
          {bundle.season.rounds}라운드(팀당 {bundle.season.games_per_team}경기) + 플레이오프 → 필요한 일정{' '}
          <b>{need.total}회</b> (정규 {need.regular}회 + 플레이오프 1회). 토요일을 {need.total}개 고르면
          라운드 대진 템플릿대로 매치업과 기록·심판 담당 팀이 자동으로 정해집니다.
        </p>
        <SaturdayCalendar selected={dates} max={need.total} onChange={setDates} />
        <div className="mt-3">
          <TextField label="장소 (선택)" value={venue} onChange={(e) => setVenue(e.target.value)} />
        </div>
      </Card>
      {preview && (
        <Card title="미리보기">
          <ol className="flex flex-col gap-2 text-sm">
            {preview.map((s) => (
              <li key={s.seq} className="rounded-xl bg-slate-50 p-2">
                <p className="font-bold">
                  {formatKoreanDate(s.game_date)} ·{' '}
                  {s.kind === 'playoff'
                    ? '플레이오프 (3라운드 후 순위로 자동 배정)'
                    : `${s.round}라운드 ${s.day_index}일차`}
                </p>
                {s.kind === 'regular' && (
                  <p className="text-slate-600">
                    {s.games
                      .map(
                        (g) =>
                          `${g.game_no}경기 ${slotName(g.black)} vs ${slotName(g.white)} (기록 ${slotName(g.record)}·심판 ${slotName(g.referee)})`,
                      )
                      .join(' / ')}
                  </p>
                )}
              </li>
            ))}
          </ol>
          {create.error && <InlineAlert>{errorMessage(create.error)}</InlineAlert>}
          <div className="mt-3">
            <Button
              loading={create.isPending}
              onClick={() => create.mutate({ p_season_id: bundle.season.id, p_items: preview })}
            >
              이 일정으로 만들기
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}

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
                  {regularLeft > 0
                    ? `순위로 4강 대진 채우기 (정규 ${regularLeft}경기 남음 — 강제)`
                    : '순위로 4강 대진 채우기'}
                </Button>
              )}
            </div>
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

// ── 설정 ───────────────────────────────────────────────────────
function SettingsTab({ bundle }: { bundle: SeasonBundle }) {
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
