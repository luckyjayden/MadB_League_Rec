import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/app/AuthContext'
import { useBackend } from '@/app/BackendContext'
import { useCurrentSeason, useMyRoles, useSeasonBundle } from '@/application/queries'
import type { Submission } from '@/application/types'
import { formatDeadline, formatKoreanDate, submissionWindowState } from '@/domain/deadline'
import { Badge, EmptyState, ErrorState, Forbidden, LoadingBlock, PageTitle } from '@/components/ui'

export function SubmissionListPage() {
  const { isAdmin, userId, loading } = useAuth()
  const season = useCurrentSeason()
  const bundle = useSeasonBundle(season.data?.id)
  const roles = useMyRoles(bundle.data)
  const backend = useBackend()
  const scheduleIds = bundle.data?.schedules.map((s) => s.id) ?? []
  const subs = useQuery({
    queryKey: ['submissions', season.data?.id],
    queryFn: () =>
      backend.select<Submission>('submissions', {
        filters: [{ col: 'schedule_id', op: 'in', value: scheduleIds }],
      }),
    enabled: scheduleIds.length > 0,
  })

  if (loading || season.isLoading || bundle.isLoading) return <LoadingBlock />
  if (!userId) return <Forbidden message="로그인한 주장만 제출서를 작성할 수 있습니다." />
  if (bundle.error) return <ErrorState error={bundle.error} />
  if (!bundle.data) return <EmptyState title="진행 중인 리그가 없습니다" />
  const teams = isAdmin ? bundle.data.teams : roles.captainTeams
  if (!teams.length) return <Forbidden message="이번 시즌 주장만 제출서를 작성할 수 있습니다." />

  return (
    <div>
      <PageTitle sub="작성 기간: 경기 5일 전(월) 00:00 ~ 2일 전(목) 24:00. 마감 후에는 관리자가 연 일정만 수정할 수 있습니다.">
        제출서
      </PageTitle>
      <ol className="flex flex-col gap-2">
        {bundle.data.schedules.map((s) => {
          const window = submissionWindowState(s.game_date)
          return (
            <li key={s.id} className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="font-bold">{formatKoreanDate(s.game_date)}</span>
                <span className="text-xs text-slate-500">
                  {s.kind === 'playoff' ? '플레이오프' : `${s.round}R ${s.day_index}일차`}
                </span>
                {window === 'open' && (
                  <Badge tone="green">
                    작성 중 · {formatDeadline(new Date(s.submission_deadline_at))} 마감
                  </Badge>
                )}
                {window === 'not_open' && <Badge>작성 전</Badge>}
                {window === 'closed' &&
                  (s.edit_unlocked ? (
                    <Badge tone="yellow">마감 · 수정 허용됨</Badge>
                  ) : (
                    <Badge tone="red">마감</Badge>
                  ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {teams.map((t) => {
                  const sub = subs.data?.find((x) => x.schedule_id === s.id && x.team_id === t.id)
                  return (
                    <Link
                      key={t.id}
                      to={`/submit/${s.id}?team=${t.id}`}
                      className="flex min-h-11 items-center gap-2 rounded-xl bg-slate-50 px-3 text-sm ring-1 ring-slate-200 hover:bg-slate-100"
                    >
                      <b>{t.name}팀</b>
                      {sub?.status === 'submitted' ? (
                        <Badge tone="green">제출 완료</Badge>
                      ) : sub ? (
                        <Badge tone="yellow">임시 저장</Badge>
                      ) : (
                        <Badge tone="slate">미제출</Badge>
                      )}
                    </Link>
                  )
                })}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
