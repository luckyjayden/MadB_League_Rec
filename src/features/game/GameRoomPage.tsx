/** 경기 룸: 매치업·실시간 점수·박스스코어·담당자, 기록자 [기록 시작하기], 관리자 정정 */
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '@/app/AuthContext'
import { useBackend } from '@/app/BackendContext'
import {
  useGame,
  useGameStats,
  usePlayers,
  useScheduleDetail,
  useSeasonBundle,
  useRpc,
} from '@/application/queries'
import { useRecorder } from '@/application/recording/useRecorder'
import type { Side } from '@/application/types'
import { formatKoreanDate, leagueToday } from '@/domain/deadline'
import { quarterLabel } from '@/domain/quarters'
import { isDoublePoints } from '@/domain/rotation'
import { STAT_SHORT_LABELS, STAT_TYPES, playerLine, teamFouls, teamLine } from '@/domain/stats'
import { errorMessage } from '@/infrastructure/errors'
import { Badge, Button, Card, Dialog, ErrorState, InlineAlert, LoadingBlock, cx } from '@/components/ui'
import { DoubleBadge, GameStatusBadge, SideChip, gameKindLabel, sideLabel, teamName } from '@/components/game'
import { usePageHeader } from '@/components/pageHeader'

export function GameRoomPage() {
  const { gameId } = useParams()
  const game = useGame(gameId)
  const detail = useScheduleDetail(game.data?.schedule_id)
  const bundle = useSeasonBundle(detail.data?.schedule.season_id)
  const players = usePlayers()
  const stats = useGameStats(gameId)
  const { userId, profile, isAdmin } = useAuth()
  const { state } = useRecorder(gameId, null, userId)
  const [startOpen, setStartOpen] = useState(false)

  const playerById = useMemo(() => new Map((players.data ?? []).map((p) => [p.id, p])), [players.data])
  const teams = bundle.data?.teamById ?? new Map()

  // 모바일 상단 바: 뒤로 가기 + 경기 이름 (디자인)
  const headGame = state?.game ?? game.data
  const headSchedule = detail.data?.schedule
  usePageHeader(
    headGame && headSchedule
      ? {
          kind: 'back',
          title: `경기 룸 · ${gameKindLabel(headGame)}`,
          sub: `${formatKoreanDate(headSchedule.game_date)} · ${
            headSchedule.kind === 'playoff'
              ? '플레이오프'
              : `${headSchedule.round}라운드 ${headSchedule.day_index}일차`
          } · ${headGame.quarters}쿼터 경기`,
          backTo: '/',
          backLabel: '홈으로',
        }
      : null,
  )

  if (game.isLoading || detail.isLoading) return <LoadingBlock />
  if (game.error || !game.data)
    return <ErrorState error={game.error ?? '경기를 찾을 수 없습니다'} onRetry={() => void game.refetch()} />
  if (detail.error || !detail.data)
    return <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />

  const g = state?.game ?? game.data
  const d = detail.data
  const isToday = d.schedule.game_date === leagueToday()
  const myScoresheet =
    !!profile?.player_id &&
    d.recordAssignments.some(
      (r) => r.game_id === g.id && r.role === 'scoresheet' && r.player_id === profile.player_id,
    )
  const totals = state?.totals
  const quarter = Math.max(1, ...(state?.sides.map((s) => s.current_quarter) ?? [1]))
  const mySide = state?.sides.find((s) => s.recorder_user_id === userId)
  const result = (teamId: string | null) => stats.data?.results.find((r) => r.team_id === teamId)
  const pname = (id: string) => playerById.get(id)?.name ?? '선수'
  const entriesOf = (teamId: string | null) =>
    d.entries
      .filter((e) => e.game_id === g.id && e.team_id === teamId)
      .sort((a, b) => a.entry_no - b.entry_no)
  const canStart =
    (g.status === 'scheduled' || g.status === 'live') &&
    (myScoresheet || isAdmin) &&
    !!g.black_team_id &&
    !!g.white_team_id

  const recorderStatus = (s: Side) => {
    const row = state?.sides.find((x) => x.side === s)
    if (!row) return { text: '대기', live: false }
    const who = row.recorder_player_id ? pname(row.recorder_player_id) : '기록자'
    const me = row.recorder_user_id === userId ? ' · 나' : ''
    if (row.finished_at) return { text: `${who}${me} 기록 종료`, live: false }
    const online = state?.presence.some((p) => p.role === 'recorder' && p.side === s)
    return online
      ? { text: `● ${who}${me} 기록 중`, live: true }
      : { text: `${who}${me} 연결 끊김`, live: false }
  }
  const roundTitle =
    d.schedule.kind === 'playoff' ? '플레이오프' : `${d.schedule.round}라운드 ${d.schedule.day_index}일차`

  return (
    <div className="flex flex-col gap-3.5 pb-24 lg:pb-0">
      <div className="hidden items-center gap-1 lg:flex">
        <Link
          to="/"
          aria-label="홈으로"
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
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-bold lg:text-xl lg:font-black">경기 룸 · {gameKindLabel(g)}</h1>
            <GameStatusBadge status={g.status} />
            {g.overtime_count > 0 && <Badge tone="yellow">연장 {g.overtime_count}회</Badge>}
          </div>
          <p className="text-xs text-slate-500 lg:text-sm">
            {formatKoreanDate(d.schedule.game_date)} · {roundTitle} · {g.quarters}쿼터 경기
            {d.schedule.venue ? ` · ${d.schedule.venue}` : ''}
          </p>
        </div>
      </div>

      {/* 모바일은 상단 바에 제목만 있으므로 끝난 경기의 상태를 여기에 보여 준다 */}
      {(g.status === 'finalized' || g.status === 'forfeit' || g.overtime_count > 0) && (
        <div className="flex flex-wrap items-center gap-2 lg:hidden">
          <GameStatusBadge status={g.status} />
          {g.overtime_count > 0 && <Badge tone="yellow">연장 {g.overtime_count}회</Badge>}
        </div>
      )}
      {/* 스코어보드 */}
      <section
        className="rounded-2xl bg-brand-900 px-4 py-3.5 text-white lg:rounded-[20px] lg:px-7 lg:py-5"
        aria-label="스코어보드"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-center">
          {(['black', 'white'] as const).map((side, i) => {
            const teamId = side === 'black' ? g.black_team_id : g.white_team_id
            const r = result(teamId)
            return (
              <div
                key={side}
                className={cx('flex min-w-0 flex-col items-center gap-1', i === 1 && 'order-3')}
              >
                <span
                  className={cx(
                    'rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                    side === 'black'
                      ? 'border border-brand-300 bg-team-black text-white'
                      : 'bg-white text-team-black',
                  )}
                >
                  {sideLabel(side)}
                </span>
                <span className="max-w-full truncate text-lg font-black lg:text-2xl">
                  {teamName(teams, teamId)}
                </span>
                {g.status === 'live' && totals && (
                  <span className="text-xs text-brand-100">팀파울 {teamFouls(totals, teamId, quarter)}</span>
                )}
                {r && (
                  <span className="text-sm">
                    <b className={r.result === 'W' ? 'text-accent-200' : 'text-brand-100'}>
                      {r.result === 'W' ? '승' : r.result === 'D' ? '무' : '패'}
                    </b>
                    {d.schedule.kind === 'regular' && (
                      <span className="text-brand-100"> · 승점 {r.league_points}</span>
                    )}
                  </span>
                )}
                {teamId && isDoublePoints(entriesOf(teamId).length) && <DoubleBadge />}
              </div>
            )
          })}
          <div className="order-2 flex flex-col items-center gap-0.5">
            {g.status === 'live' && (
              <span className="rounded-full bg-accent-200 px-2 py-0.5 text-[11px] font-black text-accent-900">
                LIVE · {quarterLabel(quarter, g.quarters)}
              </span>
            )}
            {g.status === 'scheduled' ? (
              <span className="text-sm text-brand-100">vs</span>
            ) : (
              <span
                className={cx(
                  'tabular whitespace-nowrap font-display font-bold leading-none lg:text-[76px]',
                  // 세 자리 점수는 좁은 화면에서 글자를 줄여 한 줄에 담는다
                  totals &&
                    Math.max(
                      teamLine(totals, g.black_team_id).points,
                      teamLine(totals, g.white_team_id).points,
                    ) >= 100
                    ? 'text-[38px]'
                    : 'text-[52px]',
                )}
              >
                {(['black', 'white'] as const).map((side, i) => {
                  const teamId = side === 'black' ? g.black_team_id : g.white_team_id
                  const forfeited = side === 'black' ? g.black_forfeit : g.white_forfeit
                  const v =
                    g.status === 'forfeit'
                      ? forfeited
                        ? '몰수'
                        : '–'
                      : totals
                        ? teamLine(totals, teamId).points
                        : 0
                  return (
                    <span key={side}>
                      {i === 1 && <span className="mx-1.5 text-brand-300">:</span>}
                      {v}
                    </span>
                  )
                })}
              </span>
            )}
          </div>
        </div>
        {g.shootout_winner_team_id && (
          <p className="mt-2 text-center text-sm text-accent-200">
            승부 자유투 승리: {teamName(teams, g.shootout_winner_team_id)}
          </p>
        )}
      </section>

      {/* 기록자 */}
      <section className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
        <h2 className="text-[15px] font-black">기록자</h2>
        {(['black', 'white'] as const).map((s) => {
          const st = recorderStatus(s)
          return (
            <div key={s} className="flex justify-between gap-2 text-sm">
              <span>
                {sideLabel(s)} · {teamName(teams, s === 'black' ? g.black_team_id : g.white_team_id)}
              </span>
              <span className={st.live ? 'font-bold text-brand-700' : 'text-slate-500'}>{st.text}</span>
            </div>
          )
        })}
        <p className="border-t border-slate-100 pt-1.5 text-xs text-slate-500">
          기록 담당 {teamName(teams, g.record_team_id)} · 심판 {teamName(teams, g.referee_team_id)}
        </p>
      </section>

      {/* 엔트리 */}
      <div className="grid grid-cols-2 gap-2.5">
        {(['black', 'white'] as const).map((side) => {
          const teamId = side === 'black' ? g.black_team_id : g.white_team_id
          const entries = entriesOf(teamId)
          const double = !!teamId && isDoublePoints(entries.length)
          return (
            <section
              key={side}
              className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-slate-200 bg-white p-3.5"
            >
              <div className="flex flex-col gap-0.5">
                <h2 className="text-[15px] font-black">
                  {sideLabel(side)} · {teamName(teams, teamId)}
                </h2>
                <span className={cx('text-xs', double ? 'font-bold text-accent-800' : 'text-slate-500')}>
                  엔트리 {entries.length}명{double && ' · 승점 2배'}
                </span>
              </div>
              {entries.length === 0 ? (
                <p className="text-sm text-slate-500">엔트리가 아직 제출되지 않았습니다.</p>
              ) : (
                <ol className="flex flex-col gap-1 text-sm">
                  {entries.map((e) => (
                    <li key={e.player_id} className="flex gap-2">
                      <span className="tabular w-[18px] shrink-0 text-right font-bold text-brand-700">
                        {e.entry_no}
                      </span>
                      <span className="truncate">{pname(e.player_id)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )
        })}
      </div>

      {/* 기록 시작 */}
      {canStart && (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white px-4 pb-5 pt-3 lg:static lg:rounded-2xl lg:border lg:p-4">
          {mySide && g.status === 'live' ? (
            <Link
              to={`/games/${g.id}/record?side=${mySide.side}`}
              className="flex h-[54px] items-center justify-center rounded-[14px] bg-brand-700 text-[17px] font-bold text-white hover:bg-brand-800"
            >
              {sideLabel(mySide.side)} 기록 이어서 하기
            </Link>
          ) : (
            <>
              <Button
                className="h-[54px] w-full rounded-[14px] text-[17px]"
                onClick={() => setStartOpen(true)}
                disabled={!isToday && !isAdmin}
              >
                기록 시작하기
              </Button>
              {typeof navigator !== 'undefined' && !('wakeLock' in navigator) && (
                <p className="mt-2 text-center text-xs text-accent-800">
                  이 기기는 화면 꺼짐 방지를 지원하지 않습니다. 경기 중에는 설정에서 자동 잠금을 꺼 주세요.
                </p>
              )}
              {!isToday && (
                <p className="mt-2 text-center text-xs text-slate-500">
                  {isAdmin
                    ? '관리자는 경기 당일이 아니어도 시작할 수 있습니다.'
                    : '경기 당일에 기록을 시작할 수 있습니다.'}
                </p>
              )}
            </>
          )}
        </div>
      )}
      {isAdmin && <AdminGameControls gameId={g.id} status={g.status} />}

      <StartDialog
        open={startOpen}
        onClose={() => setStartOpen(false)}
        gameId={g.id}
        sides={state?.sides ?? []}
        userId={userId}
        teams={teams}
        blackId={g.black_team_id}
        whiteId={g.white_team_id}
        pname={pname}
      />

      {/* 박스스코어 */}
      {(['black', 'white'] as const).map((side) => {
        const teamId = side === 'black' ? g.black_team_id : g.white_team_id
        if (!teamId) return null
        const entries = entriesOf(teamId)
        const statPlayers = new Set(
          state?.events.filter((e) => e.team_id === teamId).map((e) => e.player_id) ?? [],
        )
        const ids = [
          ...entries.map((e) => e.player_id),
          ...[...statPlayers].filter((p) => !entries.some((e) => e.player_id === p)),
        ]
        return (
          <Card
            key={side}
            title={
              <span className="flex items-center gap-2">
                <SideChip side={side} /> {teamName(teams, teamId)} 기록
              </span>
            }
          >
            {ids.length === 0 ? (
              <p className="text-sm text-slate-500">엔트리가 아직 제출되지 않았습니다.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-xs text-slate-500">
                      <th scope="col" className="py-2 text-left">
                        번호
                      </th>
                      <th scope="col" className="text-left">
                        선수
                      </th>
                      <th scope="col" className="text-right">
                        득점
                      </th>
                      {STAT_TYPES.map((s) => (
                        <th scope="col" key={s} className="text-right">
                          {STAT_SHORT_LABELS[s]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ids.map((pid) => {
                      const line = totals ? playerLine(totals, teamId, pid) : null
                      return (
                        <tr key={pid} className="tabular border-b last:border-0">
                          <td className="py-1.5 text-slate-500">
                            {entries.find((e) => e.player_id === pid)?.entry_no ?? '–'}
                          </td>
                          <td className="font-semibold">{pname(pid)}</td>
                          <td className="text-right font-black">{line?.points ?? 0}</td>
                          {STAT_TYPES.map((s) => (
                            <td key={s} className="text-right">
                              {line?.[s] ?? 0}
                            </td>
                          ))}
                        </tr>
                      )
                    })}
                    <tr className="tabular bg-slate-50 font-bold">
                      <td className="py-1.5" colSpan={2}>
                        합계
                      </td>
                      <td className="text-right">{totals ? teamLine(totals, teamId).points : 0}</td>
                      {STAT_TYPES.map((s) => (
                        <td key={s} className="text-right">
                          {totals ? teamLine(totals, teamId)[s] : 0}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )
      })}

      {/* 담당자 */}
      <Card title="담당자">
        <dl className="grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-bold text-slate-500">전광판</dt>
            <dd>
              {d.recordAssignments
                .filter((r) => r.game_id === g.id && r.role === 'scoreboard')
                .map((r) => pname(r.player_id))
                .join(', ') || '미지정'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold text-slate-500">기록지</dt>
            <dd>
              {d.recordAssignments
                .filter((r) => r.game_id === g.id && r.role === 'scoresheet')
                .map((r) => pname(r.player_id))
                .join(', ') || '미지정'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-bold text-slate-500">심판</dt>
            <dd>
              {d.refereeAssignments
                .filter((r) => r.game_id === g.id)
                .map((r) => pname(r.player_id))
                .join(', ') || '미지정'}
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  )
}

function StartDialog({
  open,
  onClose,
  gameId,
  sides,
  userId,
  teams,
  blackId,
  whiteId,
  pname,
}: {
  open: boolean
  onClose: () => void
  gameId: string
  sides: { side: Side; recorder_user_id: string; recorder_player_id: string | null }[]
  userId: string | null
  teams: Map<string, { name: string }>
  blackId: string | null
  whiteId: string | null
  pname: (id: string) => string
}) {
  const backend = useBackend()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<Side | null>(null)
  const choose = async (side: Side) => {
    setBusy(side)
    setError(null)
    try {
      await backend.rpc('claim_side', { p_game_id: gameId, p_side: side })
      // 가로 전체화면 시도 (Android Chrome 등 지원 기기)
      try {
        await document.documentElement.requestFullscreen?.()
      } catch {
        /* iOS Safari는 미지원 — 홈 화면에 추가해 쓰면 주소창이 없다 */
      }
      navigate(`/games/${gameId}/record?side=${side}`)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <Dialog open={open} title="기록할 팀을 고르세요" onClose={onClose}>
      <p className="mb-3 text-[13px] text-slate-500">
        한 경기에 팀당 기록자 1명이며, 경기 중 교대할 수 없어요. 기록지는 가로 전체화면으로 열려요.
      </p>
      <div className="flex flex-col gap-3">
        {(['black', 'white'] as const).map((side) => {
          const taken = sides.find((s) => s.side === side)
          const mine = taken?.recorder_user_id === userId
          const blocked = !!taken && !mine
          const teamId = side === 'black' ? blackId : whiteId
          const name = teamName(teams as never, teamId)
          return (
            <button
              key={side}
              type="button"
              disabled={blocked || busy !== null}
              onClick={() => void choose(side)}
              className={cx(
                'flex items-center justify-between rounded-[14px] p-4 text-left disabled:cursor-not-allowed',
                blocked
                  ? 'border border-slate-200 bg-slate-100 text-slate-500'
                  : side === 'black'
                    ? 'bg-team-black text-white hover:bg-slate-900'
                    : 'border border-slate-900 bg-white text-slate-900 hover:bg-slate-50',
              )}
            >
              <span className="flex flex-col">
                <span className={cx('text-xs', !blocked && side === 'black' && 'text-[#C9CFCB]')}>
                  {sideLabel(side)}
                </span>
                <span className="text-lg font-black">
                  {name}
                  {!blocked && ' 기록하기'}
                </span>
              </span>
              <span className="text-[13px] font-bold">
                {busy === side ? (
                  '여는 중…'
                ) : blocked ? (
                  `${taken.recorder_player_id ? pname(taken.recorder_player_id) : '다른 기록자'} 기록 중`
                ) : mine ? (
                  '내가 기록 중 · 이어서'
                ) : (
                  <span aria-hidden="true" className="text-[22px] font-normal">
                    ›
                  </span>
                )}
              </span>
            </button>
          )
        })}
        <button
          type="button"
          onClick={onClose}
          className="h-12 rounded-xl text-[15px] font-bold text-slate-500 hover:bg-slate-100"
        >
          취소
        </button>
      </div>
      {error && (
        <div className="mt-3">
          <InlineAlert>{error}</InlineAlert>
        </div>
      )}
    </Dialog>
  )
}

function AdminGameControls({ gameId, status }: { gameId: string; status: string }) {
  const navigate = useNavigate()
  const finalize = useRpc<{ p_game_id: string }>('admin_finalize_game')
  const reopen = useRpc<{ p_game_id: string }>('admin_reopen_game')
  const err = finalize.error ?? reopen.error
  return (
    <Card title="관리자">
      <div className="flex flex-wrap gap-2">
        {(['black', 'white'] as const).map((s) => (
          <Button
            key={s}
            variant="secondary"
            size="sm"
            onClick={() => navigate(`/games/${gameId}/record?side=${s}&admin=1`)}
          >
            {sideLabel(s)} 기록 정정
          </Button>
        ))}
        {status === 'live' && (
          <Button
            variant="secondary"
            size="sm"
            loading={finalize.isPending}
            onClick={() => finalize.mutate({ p_game_id: gameId })}
          >
            강제 확정
          </Button>
        )}
        {status === 'finalized' && (
          <Button
            variant="secondary"
            size="sm"
            loading={reopen.isPending}
            onClick={() => reopen.mutate({ p_game_id: gameId })}
          >
            확정 해제
          </Button>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500">확정 후 정정은 변경 이력(변경자·시각)에 남습니다.</p>
      {err && (
        <div className="mt-2">
          <InlineAlert>{errorMessage(err)}</InlineAlert>
        </div>
      )}
    </Card>
  )
}
