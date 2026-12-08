import type { Standing } from '@/application/types'
import { EmptyState } from '@/components/ui'

export function StandingsTable({ standings, compact }: { standings: Standing[]; compact?: boolean }) {
  if (!standings.length) return <EmptyState title="팀이 없습니다" />
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">팀 순위: 승점, 득실차 순</caption>
        <thead>
          <tr className="border-b text-xs text-slate-500">
            <th scope="col" className="py-2 text-left">
              순위
            </th>
            <th scope="col" className="text-left">
              팀
            </th>
            <th scope="col" className="text-right">
              경기
            </th>
            <th scope="col" className="text-right">
              승
            </th>
            <th scope="col" className="text-right">
              무
            </th>
            <th scope="col" className="text-right">
              패
            </th>
            <th scope="col" className="text-right">
              승점
            </th>
            <th scope="col" className="text-right">
              득실
            </th>
            {!compact && (
              <>
                <th scope="col" className="text-right">
                  득점
                </th>
                <th scope="col" className="text-right">
                  실점
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {standings.map((s) => (
            <tr key={s.team_id} className="tabular border-b last:border-0">
              <td className="py-2 font-bold">{s.rank}</td>
              <td className="font-semibold">{s.name}</td>
              <td className="text-right">{s.games_played}</td>
              <td className="text-right">{s.wins}</td>
              <td className="text-right">{s.draws}</td>
              <td className="text-right">{s.losses}</td>
              <td className="text-right font-black text-brand-800">{s.points}</td>
              <td className="text-right">{s.point_diff > 0 ? `+${s.point_diff}` : s.point_diff}</td>
              {!compact && (
                <>
                  <td className="text-right">{s.points_for}</td>
                  <td className="text-right">{s.points_against}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
