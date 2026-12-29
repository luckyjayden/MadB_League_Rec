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
import { formatKoreanDate, formatShortDate, leagueToday } from '@/domain/deadline'
import { quarterShortLabel } from '@/domain/quarters'
import { isDoublePoints } from '@/domain/rotation'
import { teamFouls, teamLine } from '@/domain/stats'
import { Card, EmptyState, ErrorState, LoadingBlock, cx } from '@/components/ui'
import { GameStatusBadge, gameKindLabel, teamName } from '@/components/game'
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

function scheduleTitle(s: Schedule) {
  return s.kind === 'playoff' ? '플레이오프' : `${s.round}라운드 ${s.day_index}일차`
}

function HomeContent({ bundle }: { bundle: SeasonBundle }) {
  const today = leagueToday()
  const todaySchedule = bundle.schedules.find((s) => s.game_date === today)
  const liveGames = bundle.games.filter((g) => g.status === 'live')

  return (
    <div className="flex flex-col gap-4 lg:gap-5">
      {/* 리그 이름은 헤더 배지로 보이므로 제목은 화면 낭독기용으로 둔다 */}
      <h1 className="sr-only">{bundle.season.name}</h1>
      {bundle.season.champion_team_id && (
        <p className="rounded-2xl bg-accent-100 px-4 py-3 text-[15px] font-bold text-accent-950">
          우승 · {teamName(bundle.teamById, bundle.season.champion_team_id)}
        </p>
      )}

      {liveGames.length > 0 && (
        <section aria-label="실시간 스코어보드" className="flex flex-col gap-3">
          {liveGames.map((g) => (
            <LiveScoreboard key={g.id} game={g} bundle={bundle} />
          ))}
        </section>
      )}

      {todaySchedule && <RecorderBanner schedule={todaySchedule} bundle={bundle} />}
      {todaySchedule && <TodayGames schedule={todaySchedule} bundle={bundle} />}

      <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
        <Card title="1 · 팀 순위" action={<span className="text-xs text-slate-500">승점 → 득실차</span>}>
          <StandingsTable standings={bundle.standings} compact />
          <Link className="mt-2 inline-block text-[13px] font-bold text-brand-700" to="/standings">
            전체 순위 ›
          </Link>
        </Card>
        <LeadersWidget seasonId={bundle.season.id} />
        <ScheduleWidget bundle={bundle} />
        <Card title="4 · 이번 주 MVP" action={<span className="text-xs text-slate-500">참석자만 투표</span>}>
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
  const q = quarterShortLabel(quarter, g.quarters)
  const schedule = bundle.schedules.find((s) => s.id === g.schedule_id)
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-brand-900 p-4 text-white lg:flex-row lg:flex-wrap lg:items-center lg:gap-6 lg:rounded-[20px] lg:px-7 lg:py-5">
      <div className="flex items-center justify-between lg:min-w-[200px] lg:flex-col lg:items-start lg:gap-1.5">
        <div className="flex items-center gap-2 text-[13px] font-bold lg:flex-col lg:items-start lg:gap-1.5">
          <span className="flex items-center gap-1 rounded-full bg-accent-200 px-2 py-0.5 text-[11px] font-black text-accent-900 lg:text-xs">
            <span className="live-dot" aria-hidden="true">
              ●
            </span>{' '}
            LIVE<span className="hidden lg:inline"> · {q}</span>
          </span>
          <span className="lg:text-[15px]">
            {gameKindLabel(g)} · {g.quarters}쿼터 경기<span className="lg:hidden"> · {q}</span>
          </span>
          {schedule && (
            <span className="hidden text-[13px] font-normal text-brand-100 lg:block">
              {formatKoreanDate(schedule.game_date)} · {scheduleTitle(schedule)}
            </span>
          )}
        </div>
        <Link to={`/games/${game.id}`} className="text-[13px] font-bold text-accent-200 lg:hidden">
          경기 룸 ›
        </Link>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center lg:min-w-[360px] lg:flex-1">
        <ScoreSide
          side="black"
          name={teamName(bundle.teamById, g.black_team_id)}
          fouls={totals ? teamFouls(totals, g.black_team_id, quarter) : 0}
        />
        <div
          className={cx(
            'tabular flex items-center gap-2.5 whitespace-nowrap font-display font-bold leading-none lg:text-[76px]',
            // 세 자리 점수는 좁은 화면에서 글자를 줄여 한 줄에 담는다
            Math.max(black, white) >= 100 ? 'text-[44px]' : 'text-[60px]',
          )}
          aria-label={`${black} 대 ${white}`}
        >
          <span>{black}</span>
          <span className="text-[40px] text-brand-300 lg:text-[52px]">:</span>
          <span>{white}</span>
        </div>
        <ScoreSide
          side="white"
          name={teamName(bundle.teamById, g.white_team_id)}
          fouls={totals ? teamFouls(totals, g.white_team_id, quarter) : 0}
        />
      </div>
      <Link
        to={`/games/${game.id}`}
        className="hidden rounded-xl bg-accent-200 px-[18px] py-3 text-sm font-bold text-accent-950 lg:block"
      >
        경기 룸 보기
      </Link>
    </div>
  )
}

function ScoreSide({ side, name, fouls }: { side: 'black' | 'white'; name: string; fouls: number }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1.5">
      <span
        className={cx(
          'rounded-full px-2.5 py-0.5 text-[11px] font-bold lg:px-3 lg:text-xs',
          side === 'black' ? 'border border-brand-300 bg-team-black text-white' : 'bg-white text-team-black',
        )}
      >
        {side === 'black' ? '블랙' : '화이트'}
      </span>
      <span className="max-w-full truncate text-xl font-black lg:text-2xl">{name}</span>
      <span className="text-xs text-brand-100 lg:text-[13px]">팀파울 {fouls}</span>
    </div>
  )
}

// ── 기록자 안내 ──────────────────────────────────────────────────
function RecorderBanner({ schedule, bundle }: { schedule: Schedule; bundle: SeasonBundle }) {
  const roles = useMyRoles(bundle)
  const game = bundle.games.find(
    (g) =>
      g.schedule_id === schedule.id &&
      roles.recorderGameIds.includes(g.id) &&
      g.status !== 'finalized' &&
      g.status !== 'forfeit',
  )
  if (!game) return null
  return (
    <Link
      to={`/games/${game.id}`}
      className="flex items-center justify-between rounded-[14px] bg-accent-200 px-4 py-3.5 text-accent-950 hover:bg-accent-400"
    >
      <span className="flex flex-col gap-0.5">
        <span className="text-xs font-medium">기록자로 등록된 오늘 경기가 있어요</span>
        <span className="text-[15px] font-bold">
          {gameKindLabel(game)} {teamName(bundle.teamById, game.black_team_id)} vs{' '}
          {teamName(bundle.teamById, game.white_team_id)} · 기록 시작하기
        </span>
      </span>
      <span aria-hidden="true" className="text-[22px] font-bold">
        ›
      </span>
    </Link>
  )
}

// ── 당일 경기 ────────────────────────────────────────────────────
function TeamTile({ name, side }: { name: string; side: 'black' | 'white' }) {
  return (
    <span
      className={cx(
        'inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-md px-1.5 text-xs lg:h-7 lg:min-w-7 lg:rounded-lg lg:text-[15px]',
        side === 'black' ? 'bg-slate-900 text-white' : 'border border-slate-900 bg-white text-slate-900',
      )}
    >
      {name}
    </span>
  )
}

function TodayGames({ schedule, bundle }: { schedule: Schedule; bundle: SeasonBundle }) {
  const detail = useScheduleDetail(schedule.id)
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
    <section
      aria-labelledby="today-games"
      className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 lg:border-0 lg:bg-transparent lg:p-0"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="today-games" className="text-[17px] font-black lg:text-lg">
          오늘의 경기
        </h2>
        <span className="text-xs text-slate-500 lg:text-[13px]">
          {formatKoreanDate(schedule.game_date)} · {scheduleTitle(schedule)}
          {schedule.venue && <span className="hidden sm:inline"> · {schedule.venue}</span>}
        </span>
      </div>
      <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] lg:gap-3">
        {games.map((g) => {
          const score = bundle.scores.get(g.id)
          const doubles = [g.black_team_id, g.white_team_id].filter(
            (t): t is string => !!t && isDoublePoints(entryCount(g.id, t)),
          )
          const done = g.status === 'finalized' || g.status === 'forfeit'
          const scoreText =
            g.status === 'forfeit' ? '몰수' : `${score?.black_score ?? 0} : ${score?.white_score ?? 0}`
          return (
            <Link
              key={g.id}
              to={`/games/${g.id}`}
              aria-label={`${gameKindLabel(g)} 경기 룸`}
              className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-slate-900 hover:bg-slate-100 lg:flex lg:flex-col lg:items-stretch lg:rounded-2xl lg:border lg:border-slate-200 lg:bg-white lg:px-4 lg:py-3.5 lg:hover:border-brand-200 lg:hover:bg-white"
            >
              <span className="flex flex-col lg:hidden">
                <span className="text-[13px] font-bold">{gameKindLabel(g)}</span>
                <span className="text-[11px] text-slate-500">{g.quarters}쿼터</span>
              </span>
              <span className="hidden items-center justify-between lg:flex">
                <span className="text-[13px] font-bold">
                  {gameKindLabel(g)} · {g.quarters}쿼터
                </span>
                <GameStatusBadge status={g.status} />
              </span>
              <span className="flex min-w-0 flex-col gap-1 lg:gap-2">
                <span className="flex items-center gap-1.5 text-[15px] font-bold lg:gap-2 lg:text-xl lg:font-black">
                  <TeamTile side="black" name={teamName(bundle.teamById, g.black_team_id)} />
                  <span className="text-xs font-medium text-slate-500 lg:text-[13px]">vs</span>
                  <TeamTile side="white" name={teamName(bundle.teamById, g.white_team_id)} />
                  {g.status !== 'scheduled' && (
                    <span className="tabular ml-auto hidden font-display text-2xl font-bold lg:inline">
                      {scoreText}
                    </span>
                  )}
                </span>
                <span className="hidden text-xs text-slate-500 lg:block">
                  참석{' '}
                  {[g.black_team_id, g.white_team_id]
                    .map((t) => `${teamName(bundle.teamById, t)} ${t ? (attendeesByTeam.get(t) ?? 0) : 0}명`)
                    .join(' · ')}
                </span>
                {doubles.map((t) => (
                  <span
                    key={t}
                    className="text-[11px] font-bold text-accent-800 lg:self-start lg:rounded-full lg:bg-accent-100 lg:px-2 lg:py-0.5 lg:font-black lg:text-accent-900"
                  >
                    승점 2배 · {teamName(bundle.teamById, t)} (엔트리 {entryCount(g.id, t)}명)
                  </span>
                ))}
              </span>
              <span className="flex flex-col items-end gap-0.5 lg:hidden">
                {done || g.status === 'live' ? (
                  <>
                    <GameStatusBadge status={g.status} />
                    {g.status !== 'live' && <span className="tabular text-sm font-bold">{scoreText}</span>}
                  </>
                ) : (
                  <span className="text-xs font-medium text-slate-500">예정</span>
                )}
              </span>
            </Link>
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
    <Card title="2 · 개인 기록 순위" action={<span className="text-xs text-slate-500">경기당 평균</span>}>
      <div role="tablist" aria-label="기록 항목" className="mb-2 flex flex-wrap gap-1.5">
        {LEADER_CATEGORIES.map((x, i) => (
          <button
            key={x.label}
            role="tab"
            aria-selected={i === cat}
            type="button"
            onClick={() => setCat(i)}
            className={cx(
              'h-9 rounded-full border px-3.5 text-[13px] font-bold',
              i === cat
                ? 'border-brand-700 bg-brand-700 text-white'
                : 'border-slate-300 bg-white text-slate-900 hover:border-brand-500',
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
        <ol className="flex flex-col">
          {rows.map((r, i) => (
            <li
              key={r.player_id}
              className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-2 border-t border-slate-100 py-2 lg:grid-cols-[28px_minmax(0,1fr)_auto]"
            >
              <span className="font-bold text-brand-700">{i + 1}</span>
              <span className="truncate text-sm font-bold lg:text-[15px]">
                {r.player_name}{' '}
                <span className="text-xs font-normal text-slate-500 lg:text-[13px]">
                  {r.team_name && r.team_name}
                </span>
              </span>
              <span className="tabular font-display text-[22px] font-bold lg:text-2xl">
                {Number(r[c.key] ?? 0).toFixed(1)}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-2 flex flex-wrap items-baseline justify-between gap-2 text-xs text-slate-500">
        <span>경기당 평균 · 소속 팀 정규 경기 수 기준 · 플레이오프·몰수 상대 경기 제외</span>
        <Link className="text-[13px] font-bold text-brand-700" to="/standings#leaders">
          전체 기록 ›
        </Link>
      </p>
    </Card>
  )
}

// ── 리그 일정 ────────────────────────────────────────────────────
function ScheduleWidget({ bundle }: { bundle: SeasonBundle }) {
  const today = leagueToday()
  const todays = bundle.schedules.filter((s) => s.game_date === today)
  const upcoming = bundle.schedules.filter((s) => s.game_date > today).slice(0, 2)
  const recent = bundle.schedules.filter((s) => s.game_date < today).slice(-1)
  return (
    <Card
      title="3 · 리그 일정"
      action={
        <Link className="text-[13px] font-bold text-brand-700" to="/schedule">
          전체 일정 ›
        </Link>
      }
    >
      {todays.length + upcoming.length + recent.length === 0 && <EmptyState title="등록된 일정이 없습니다" />}
      <div className="flex flex-col gap-2">
        {todays.map((s) => (
          <ScheduleRow key={s.id} schedule={s} bundle={bundle} tone="today" />
        ))}
        {upcoming.map((s) => (
          <ScheduleRow
            key={s.id}
            schedule={s}
            bundle={bundle}
            tone={s.kind === 'playoff' ? 'playoff' : 'next'}
          />
        ))}
        {recent.map((s) => (
          <ScheduleRow key={s.id} schedule={s} bundle={bundle} tone="past" />
        ))}
      </div>
    </Card>
  )
}

const ROW_TONES = {
  today: { box: 'bg-brand-50', date: 'font-black text-brand-900', body: '' },
  next: { box: 'border border-slate-200 bg-white', date: 'font-black text-slate-900', body: '' },
  playoff: { box: 'bg-accent-100', date: 'font-black text-accent-900', body: 'text-accent-950' },
  past: { box: 'bg-slate-50', date: 'font-bold text-slate-500', body: 'text-slate-500' },
} as const

function ScheduleRow({
  schedule,
  bundle,
  tone,
}: {
  schedule: Schedule
  bundle: SeasonBundle
  tone: keyof typeof ROW_TONES
}) {
  const t = ROW_TONES[tone]
  const games = bundle.games.filter((g) => g.schedule_id === schedule.id)
  // 4강 대진이 아직 안 정해진 플레이오프는 순위로 안내한다
  const playoffUndecided =
    schedule.kind === 'playoff' && games.every((g) => !g.black_team_id && !g.white_team_id)
  return (
    <div
      className={cx(
        'grid grid-cols-[64px_minmax(0,1fr)] gap-2.5 rounded-xl px-3 py-2.5 text-[13px] lg:grid-cols-[76px_minmax(0,1fr)] lg:px-3.5 lg:py-3 lg:text-sm',
        t.box,
      )}
    >
      <span className={t.date}>{formatShortDate(schedule.game_date)}</span>
      <span className={cx('flex min-w-0 flex-col gap-0.5', t.body)}>
        <span>
          <b className={tone === 'past' ? 'font-medium' : undefined}>{scheduleTitle(schedule)}</b>
          {tone === 'today' && ' · 오늘'}
          {tone === 'past' && ' · 종료'}
        </span>
        {playoffUndecided && <span>4강 1위–4위 · 3위–2위 → 결승</span>}
        {/* 지난 일정은 디자인대로 한 줄만: 결과는 전체 일정에서 본다 */}
        {!playoffUndecided && tone !== 'past' && games.length > 0 && (
          <span className={cx('flex flex-wrap gap-y-0.5', tone === 'playoff' ? '' : 'text-slate-500')}>
            {games.map((g, i) => {
              const sc = bundle.scores.get(g.id)
              const done = g.status === 'finalized' || g.status === 'forfeit'
              return (
                <Link
                  key={g.id}
                  to={`/games/${g.id}`}
                  className="whitespace-nowrap hover:text-brand-700 hover:underline"
                >
                  <span className={g.kind === 'regular' ? 'sr-only lg:not-sr-only' : undefined}>
                    {gameKindLabel(g)}{' '}
                  </span>
                  {teamName(bundle.teamById, g.black_team_id)}
                  {done ? (
                    <b className="tabular mx-1 text-slate-900">
                      {g.status === 'forfeit' ? '몰수' : `${sc?.black_score}:${sc?.white_score}`}
                    </b>
                  ) : (
                    '–'
                  )}
                  {teamName(bundle.teamById, g.white_team_id)}
                  {/* 구분점은 뒤에 붙여, 줄이 바뀌어도 다음 줄이 점으로 시작하지 않게 한다 */}
                  {i < games.length - 1 && <span aria-hidden="true">&nbsp;·&nbsp;</span>}
                </Link>
              )
            })}
          </span>
        )}
      </span>
    </div>
  )
}
