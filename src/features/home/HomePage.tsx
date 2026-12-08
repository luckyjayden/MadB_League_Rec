import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '@/app/AuthContext'
import {
  useCurrentSeason,
  useMyRoles,
  usePlayerSeasonStats,
  useScheduleDetail,
  useSeasonBundle,
  type SeasonBundle,
} from '@/application/queries'
import { useRecorder } from '@/application/recording/useRecorder'
import type { Game, Schedule } from '@/application/types'
import { formatKoreanDate, leagueToday } from '@/domain/deadline'
import { quarterShortLabel } from '@/domain/quarters'
import { isDoublePoints } from '@/domain/rotation'
import { teamFouls, teamLine } from '@/domain/stats'
import { Card, EmptyState, ErrorState, LoadingBlock, cx } from '@/components/ui'
import { DoubleBadge, GameStatusBadge, SideChip, gameKindLabel, teamName } from '@/components/game'
import { StandingsTable } from '../standings/StandingsTable'
import { LEADER_CATEGORIES, sortLeaders } from '../standings/leaders'

export function HomePage() {
  const season = useCurrentSeason()
  const bundle = useSeasonBundle(season.data?.id)

  if (season.isLoading || (season.data && bundle.isLoading)) return <LoadingBlock />
  if (season.error) return <ErrorState error={season.error} onRetry={() => void season.refetch()} />
  if (!season.data)
    return (
      <EmptyState title="아직 리그가 없습니다" body="관리자가 리그를 만들면 일정과 순위가 여기에 보입니다." />
    )
  if (bundle.error || !bundle.data)
    return <ErrorState error={bundle.error} onRetry={() => void bundle.refetch()} />
  return <HomeContent bundle={bundle.data} />
}

function HomeContent({ bundle }: { bundle: SeasonBundle }) {
  const today = leagueToday()
  const todaySchedule = bundle.schedules.find((s) => s.game_date === today)
  const liveGames = bundle.games.filter((g) => g.status === 'live')

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between">
        <h1 className="text-lg font-black">{bundle.season.name}</h1>
        {bundle.season.champion_team_id && (
          <span className="text-sm font-bold text-brand-700">
            🏆 우승 {teamName(bundle.teamById, bundle.season.champion_team_id)}
          </span>
        )}
      </div>

      {liveGames.length > 0 && (
        <section aria-label="실시간 스코어보드">
          <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 lg:grid lg:grid-cols-2 lg:overflow-visible">
            {liveGames.map((g) => (
              <LiveScoreboard key={g.id} game={g} bundle={bundle} />
            ))}
          </div>
        </section>
      )}

      {todaySchedule && <TodayGames schedule={todaySchedule} bundle={bundle} />}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="1. 팀 순위"
          action={
            <Link className="text-sm text-brand-700" to="/standings">
              전체
            </Link>
          }
        >
          <StandingsTable standings={bundle.standings} compact />
        </Card>
        <LeadersWidget seasonId={bundle.season.id} />
        <ScheduleWidget bundle={bundle} />
        <Card title="4. 이벤트 투표">
          <EmptyState title="이번 주 MVP 투표는 준비 중입니다" body="MVP 출시 후 2차 기능으로 추가됩니다." />
        </Card>
      </div>
    </div>
  )
}

// ── LIVE 스코어보드 ───────────────────────────────────────────────
function LiveScoreboard({ game, bundle }: { game: Game; bundle: SeasonBundle }) {
  const { userId } = useAuth()
  const { state } = useRecorder(game.id, null, userId)
  const totals = state?.totals
  const quarter = Math.max(1, ...(state?.sides.map((s) => s.current_quarter) ?? [1]))
  const g = state?.game ?? game
  const black = totals
    ? teamLine(totals, g.black_team_id).points
    : (bundle.scores.get(g.id)?.black_score ?? 0)
  const white = totals
    ? teamLine(totals, g.white_team_id).points
    : (bundle.scores.get(g.id)?.white_score ?? 0)
  return (
    <Link
      to={`/games/${game.id}`}
      className="block min-w-[85%] snap-center rounded-2xl bg-slate-900 p-4 text-white shadow-lg sm:min-w-[420px] lg:min-w-0"
      aria-label={`${gameKindLabel(g)} 실시간 스코어보드`}
    >
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 font-bold text-red-400">
          <span className="live-dot h-2 w-2 rounded-full bg-red-500" aria-hidden="true" /> LIVE ·{' '}
          {gameKindLabel(g)}
        </span>
        <span className="rounded bg-white/10 px-2 py-0.5 font-bold">
          {quarterShortLabel(quarter, g.quarters)}
        </span>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center">
        <ScoreSide
          label="블랙"
          name={teamName(bundle.teamById, g.black_team_id)}
          score={black}
          fouls={totals ? teamFouls(totals, g.black_team_id, quarter) : 0}
        />
        <span className="text-xl text-slate-500">:</span>
        <ScoreSide
          label="화이트"
          name={teamName(bundle.teamById, g.white_team_id)}
          score={white}
          fouls={totals ? teamFouls(totals, g.white_team_id, quarter) : 0}
        />
      </div>
    </Link>
  )
}

function ScoreSide({
  label,
  name,
  score,
  fouls,
}: {
  label: string
  name: string
  score: number
  fouls: number
}) {
  return (
    <div>
      <p className="text-xs text-slate-400">{label}</p>
      <p className="truncate text-sm font-bold">{name}</p>
      <p className="tabular text-5xl font-black leading-tight">{score}</p>
      <p className="text-[11px] text-slate-400">팀파울 {fouls}</p>
    </div>
  )
}

// ── 당일 경기 ────────────────────────────────────────────────────
function TodayGames({ schedule, bundle }: { schedule: Schedule; bundle: SeasonBundle }) {
  const detail = useScheduleDetail(schedule.id)
  const roles = useMyRoles(bundle)
  const games = bundle.games.filter((g) => g.schedule_id === schedule.id)

  const attendeesByTeam = useMemo(() => {
    const m = new Map<string, number>()
    if (!detail.data) return m
    for (const s of detail.data.submissions) {
      m.set(s.team_id, detail.data.attendees.filter((a) => a.submission_id === s.id).length)
    }
    return m
  }, [detail.data])
  const entryCount = (gameId: string, teamId: string | null) =>
    detail.data?.entries.filter((e) => e.game_id === gameId && e.team_id === teamId).length ?? 0

  return (
    <section aria-label="오늘 경기">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="font-bold">오늘 경기 · {formatKoreanDate(schedule.game_date)}</h2>
        {schedule.venue && <span className="text-xs text-slate-500">{schedule.venue}</span>}
      </div>
      <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 lg:grid lg:grid-cols-4 lg:overflow-visible">
        {games.map((g) => {
          const score = bundle.scores.get(g.id)
          const isRecorder = roles.recorderGameIds.includes(g.id)
          return (
            <div
              key={g.id}
              className="flex min-w-[78%] snap-center flex-col gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200 sm:min-w-[300px] lg:min-w-0"
            >
              <Link
                to={`/games/${g.id}`}
                className="flex flex-col gap-2"
                aria-label={`${gameKindLabel(g)} 경기 룸`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold">
                    {gameKindLabel(g)} <span className="font-normal text-slate-500">· {g.quarters}쿼터</span>
                  </span>
                  <GameStatusBadge status={g.status} />
                </div>
                {(['black', 'white'] as const).map((side) => {
                  const teamId = side === 'black' ? g.black_team_id : g.white_team_id
                  return (
                    <div key={side} className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <SideChip side={side} />
                        <span className="truncate font-semibold">{teamName(bundle.teamById, teamId)}</span>
                        {teamId && isDoublePoints(entryCount(g.id, teamId)) && <DoubleBadge />}
                      </div>
                      <span className="tabular text-xl font-black">
                        {g.status === 'scheduled'
                          ? ''
                          : side === 'black'
                            ? (score?.black_score ?? 0)
                            : (score?.white_score ?? 0)}
                      </span>
                    </div>
                  )
                })}
                <p className="text-xs text-slate-500">
                  기록 {teamName(bundle.teamById, g.record_team_id)} · 심판{' '}
                  {teamName(bundle.teamById, g.referee_team_id)}
                </p>
                <p className="text-xs text-slate-500">
                  참석{' '}
                  {[g.black_team_id, g.white_team_id]
                    .map((t) => `${teamName(bundle.teamById, t)} ${t ? (attendeesByTeam.get(t) ?? 0) : 0}명`)
                    .join(' · ')}
                </p>
              </Link>
              {isRecorder && g.status !== 'finalized' && g.status !== 'forfeit' && (
                <Link
                  to={`/games/${g.id}`}
                  className="mt-auto rounded-xl bg-brand-700 py-2.5 text-center font-bold text-white"
                >
                  기록 시작하기
                </Link>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

// ── 개인 기록 순위 ────────────────────────────────────────────────
function LeadersWidget({ seasonId }: { seasonId: string }) {
  const stats = usePlayerSeasonStats(seasonId)
  const [cat, setCat] = useState(0)
  const c = LEADER_CATEGORIES[cat]!
  const rows = useMemo(() => sortLeaders(stats.data ?? [], c.key).slice(0, 5), [stats.data, c.key])
  return (
    <Card
      title="2. 개인 기록 순위"
      action={
        <Link className="text-sm text-brand-700" to="/standings#leaders">
          전체
        </Link>
      }
    >
      <div role="tablist" aria-label="기록 항목" className="mb-3 flex gap-1 overflow-x-auto">
        {LEADER_CATEGORIES.map((x, i) => (
          <button
            key={x.label}
            role="tab"
            aria-selected={i === cat}
            type="button"
            onClick={() => setCat(i)}
            className={cx(
              'min-h-9 shrink-0 rounded-full px-3 text-sm',
              i === cat ? 'bg-brand-700 font-bold text-white' : 'bg-slate-100 text-slate-700',
            )}
          >
            {x.label}
          </button>
        ))}
      </div>
      {stats.isLoading ? (
        <LoadingBlock />
      ) : rows.length === 0 ? (
        <EmptyState title="아직 확정된 기록이 없습니다" />
      ) : (
        <ol className="flex flex-col gap-1.5">
          {rows.map((r, i) => (
            <li
              key={r.player_id}
              className="flex items-center justify-between rounded-lg px-2 py-1.5 odd:bg-slate-50"
            >
              <span className="flex items-center gap-2">
                <span className="w-5 text-center font-bold text-slate-400">{i + 1}</span>
                <span className="font-semibold">{r.player_name}</span>
                <span className="text-xs text-slate-500">{r.team_name}</span>
              </span>
              <span className="tabular font-bold">{Number(r[c.key] ?? 0).toFixed(2)}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-2 text-[11px] text-slate-400">
        경기당 평균 · 소속 팀 정규 경기 수 기준 (플레이오프·몰수 상대 경기 제외)
      </p>
    </Card>
  )
}

// ── 리그 일정 ────────────────────────────────────────────────────
function ScheduleWidget({ bundle }: { bundle: SeasonBundle }) {
  const today = leagueToday()
  const upcoming = bundle.schedules.filter((s) => s.game_date > today).slice(0, 2)
  const recent = bundle.schedules.filter((s) => s.game_date < today).slice(-1)
  return (
    <Card
      title="3. 리그 일정"
      action={
        <Link className="text-sm text-brand-700" to="/schedule">
          전체 일정
        </Link>
      }
    >
      {upcoming.length === 0 && recent.length === 0 && <EmptyState title="등록된 일정이 없습니다" />}
      {recent.map((s) => (
        <ScheduleRow key={s.id} schedule={s} bundle={bundle} label="최근 결과" />
      ))}
      {upcoming.map((s) => (
        <ScheduleRow key={s.id} schedule={s} bundle={bundle} label="다가오는 일정" />
      ))}
    </Card>
  )
}

function ScheduleRow({
  schedule,
  bundle,
  label,
}: {
  schedule: Schedule
  bundle: SeasonBundle
  label: string
}) {
  const games = bundle.games.filter((g) => g.schedule_id === schedule.id)
  return (
    <div className="mb-3 last:mb-0">
      <p className="mb-1 text-xs font-bold text-slate-500">
        {label} · {formatKoreanDate(schedule.game_date)} ·{' '}
        {schedule.kind === 'playoff' ? '플레이오프' : `${schedule.round}라운드 ${schedule.day_index}일차`}
      </p>
      <ul className="grid grid-cols-2 gap-1.5">
        {games.map((g) => {
          const sc = bundle.scores.get(g.id)
          const done = g.status === 'finalized' || g.status === 'forfeit'
          return (
            <li key={g.id}>
              <Link
                to={`/games/${g.id}`}
                className="block rounded-lg bg-slate-50 px-2 py-1.5 text-sm hover:bg-slate-100"
              >
                <span className="text-xs text-slate-500">{gameKindLabel(g)} </span>
                {teamName(bundle.teamById, g.black_team_id)}{' '}
                {done ? (
                  <b className="tabular">
                    {g.status === 'forfeit' ? '몰수' : `${sc?.black_score}:${sc?.white_score}`}
                  </b>
                ) : (
                  'vs'
                )}{' '}
                {teamName(bundle.teamById, g.white_team_id)}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
