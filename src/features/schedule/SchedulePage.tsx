import { Link } from 'react-router'
import { useCurrentSeason, useSeasonBundle } from '@/application/queries'
import { formatKoreanDate, leagueToday } from '@/domain/deadline'
import { EmptyState, ErrorState, LoadingBlock, PageTitle, Badge, cx } from '@/components/ui'
import { GameStatusBadge, gameKindLabel, teamName } from '@/components/game'

export function SchedulePage() {
  const season = useCurrentSeason()
  const bundle = useSeasonBundle(season.data?.id)
  if (season.isLoading || bundle.isLoading) return <LoadingBlock />
  if (!season.data) return <EmptyState title="아직 리그가 없습니다" />
  if (bundle.error || !bundle.data)
    return <ErrorState error={bundle.error} onRetry={() => void bundle.refetch()} />
  const b = bundle.data
  const today = leagueToday()

  return (
    <div>
      <PageTitle sub={`${b.schedules.length}회 · 매 일정 4경기(1·2경기 4쿼터, 3·4경기 2쿼터)`}>
        전체 일정
      </PageTitle>
      {b.schedules.length === 0 && <EmptyState title="등록된 일정이 없습니다" />}
      <ol className="flex flex-col gap-3">
        {b.schedules.map((s) => {
          const games = b.games.filter((g) => g.schedule_id === s.id)
          return (
            <li
              key={s.id}
              className={cx(
                'rounded-2xl bg-white p-3 shadow-sm ring-1',
                s.game_date === today ? 'ring-2 ring-brand-600' : 'ring-slate-200',
              )}
            >
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="font-bold">{formatKoreanDate(s.game_date)}</span>
                <Badge tone={s.kind === 'playoff' ? 'yellow' : 'slate'}>
                  {s.kind === 'playoff' ? '플레이오프' : `${s.round}라운드 ${s.day_index}일차`}
                </Badge>
                {s.game_date === today && <Badge tone="green">오늘</Badge>}
                {s.venue && <span className="text-xs text-slate-500">{s.venue}</span>}
              </div>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {games.map((g) => {
                  const sc = b.scores.get(g.id)
                  const started = g.status !== 'scheduled'
                  return (
                    <li key={g.id}>
                      <Link
                        to={`/games/${g.id}`}
                        className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 hover:bg-slate-100"
                      >
                        <span className="text-sm">
                          <span className="mr-1 text-xs text-slate-500">
                            {gameKindLabel(g)}·{g.quarters}Q
                          </span>
                          <b>{teamName(b.teamById, g.black_team_id)}</b>
                          {started && g.status !== 'forfeit' ? (
                            <b className="tabular mx-1">
                              {sc?.black_score} : {sc?.white_score}
                            </b>
                          ) : (
                            <span className="mx-1 text-slate-400">vs</span>
                          )}
                          <b>{teamName(b.teamById, g.white_team_id)}</b>
                          <span className="ml-1 block text-[11px] text-slate-500 sm:inline">
                            기록 {teamName(b.teamById, g.record_team_id)} · 심판{' '}
                            {teamName(b.teamById, g.referee_team_id)}
                          </span>
                        </span>
                        <GameStatusBadge status={g.status} />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
