import type { Standing } from '@/application/types'
import { EmptyState } from '@/components/ui'
import { withTeamSuffix } from '@/components/game'

const TH = 'font-medium'

export function StandingsTable({ standings, compact }: { standings: Standing[]; compact?: boolean }) {
  if (!standings.length) return <EmptyState title="팀이 없습니다" />
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-center text-sm lg:text-[15px]">
        <caption className="sr-only">팀 순위: 승점, 득실차 순</caption>
        <thead>
          <tr className="text-xs text-slate-500">
            <th scope="col" className={`${TH} py-1.5`}>
              순위
            </th>
            <th scope="col" className={`${TH} text-left`}>
              팀
            </th>
            <th scope="col" className={TH}>
              경기
            </th>
            <th scope="col" className={TH}>
              승
            </th>
            <th scope="col" className={TH}>
              무
            </th>
            <th scope="col" className={TH}>
              패
            </th>
            <th scope="col" className={TH}>
              승점
            </th>
            <th scope="col" className={TH}>
              득실
            </th>
            {!compact && (
              <>
                <th scope="col" className={TH}>
                  득점
                </th>
                <th scope="col" className={TH}>
                  실점
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {standings.map((s) => (
            <tr key={s.team_id} className="tabular border-t border-slate-100">
              <td className="py-2.5 font-bold text-brand-700 lg:py-[11px]">{s.rank}</td>
              <td className="text-left font-bold">{withTeamSuffix(s.name)}</td>
              <td>{s.games_played}</td>
              <td>{s.wins}</td>
              <td>{s.draws}</td>
              <td>{s.losses}</td>
              <td className="font-black">{s.points}</td>
              <td className="text-slate-500">
                {s.point_diff > 0 ? `+${s.point_diff}` : s.point_diff < 0 ? `−${-s.point_diff}` : 0}
              </td>
              {!compact && (
                <>
                  <td>{s.points_for}</td>
                  <td>{s.points_against}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
