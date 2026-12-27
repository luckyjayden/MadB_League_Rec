import { useMemo, useState } from 'react'
import { useCurrentSeason, usePlayerSeasonStats, useSeasonBundle } from '@/application/queries'
import { Card, EmptyState, ErrorState, LoadingBlock, PageTitle, cx } from '@/components/ui'
import { withTeamSuffix } from '@/components/game'
import { StandingsTable } from './StandingsTable'
import { LEADER_CATEGORIES, sortLeaders } from './leaders'

export function StandingsPage() {
  const season = useCurrentSeason()
  const bundle = useSeasonBundle(season.data?.id)
  const stats = usePlayerSeasonStats(season.data?.id)
  const [cat, setCat] = useState(0)
  const c = LEADER_CATEGORIES[cat]!
  const rows = useMemo(() => sortLeaders(stats.data ?? [], c.key), [stats.data, c.key])

  if (season.isLoading || bundle.isLoading) return <LoadingBlock />
  if (!season.data) return <EmptyState title="아직 리그가 없습니다" />
  if (bundle.error) return <ErrorState error={bundle.error} onRetry={() => void bundle.refetch()} />

  return (
    <div className="flex flex-col gap-4">
      <PageTitle sub="1차 승점, 2차 득실차. 플레이오프는 순위에 넣지 않습니다.">
        {season.data.name} 순위
      </PageTitle>
      <Card title="팀 순위">
        <StandingsTable standings={bundle.data?.standings ?? []} />
        <p className="mt-2 text-[11px] text-slate-400">
          승리 4쿼터 3점·2쿼터 2점, 무승부 1점, 엔트리 9명 이상인 경기는 그 팀만 승점 2배. 몰수 팀은 득점{' '}
          {season.data.forfeit_score}·실점 {season.data.forfeit_conceded}.
        </p>
      </Card>
      <Card title="개인 기록 (경기당 평균)">
        <div id="leaders" role="tablist" aria-label="기록 항목" className="mb-3 flex gap-1 overflow-x-auto">
          {LEADER_CATEGORIES.map((x, i) => (
            <button
              key={x.label}
              role="tab"
              type="button"
              aria-selected={i === cat}
              onClick={() => setCat(i)}
              className={cx(
                'min-h-9 shrink-0 rounded-full px-3 text-sm',
                i === cat ? 'bg-brand-700 font-bold text-white' : 'bg-slate-100',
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
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-slate-500">
                  <th scope="col" className="py-2 text-left">
                    순위
                  </th>
                  <th scope="col" className="text-left">
                    선수
                  </th>
                  <th scope="col" className="text-left">
                    팀
                  </th>
                  <th scope="col" className="text-right">
                    경기
                  </th>
                  <th scope="col" className="text-right">
                    합계
                  </th>
                  <th scope="col" className="text-right">
                    평균
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const totalKey = String(c.key).replace('_avg', '') as keyof typeof r
                  return (
                    <tr key={r.player_id} className="tabular border-b last:border-0">
                      <td className="py-2 font-bold text-slate-500">{i + 1}</td>
                      <td className="font-semibold">{r.player_name}</td>
                      <td>{r.team_name && withTeamSuffix(r.team_name)}</td>
                      <td className="text-right">{r.games}</td>
                      <td className="text-right">{String(r[totalKey] ?? 0)}</td>
                      <td className="text-right font-black">{Number(r[c.key] ?? 0).toFixed(1)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-[11px] text-slate-400">
          경기 수 = 소속 팀이 치른 정규 경기 수(엔트리에 없던 경기 포함, 몰수 상대 경기 제외).
        </p>
      </Card>
    </div>
  )
}
