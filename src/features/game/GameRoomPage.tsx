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

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link to="/schedule" className="text-sm text-brand-700">
          ← 전체 일정
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-black">
            {formatKoreanDate(d.schedule.game_date)} {gameKindLabel(g)}
          </h1>
          <GameStatusBadge status={g.status} />
          <Badge>{g.quarters}쿼터</Badge>
          {g.overtime_count > 0 && <Badge tone="yellow">연장 {g.overtime_count}회</Badge>}
        </div>
        <p className="mt-1 text-sm text-slate-500">
          기록 {teamName(teams, g.record_team_id)} · 심판 {teamName(teams, g.referee_team_id)}
          {d.schedule.venue ? ` · ${d.schedule.venue}` : ''}
        </p>
      </div>

      {/* 스코어보드 */}
      <section className="rounded-2xl bg-slate-900 p-4 text-white" aria-label="스코어보드">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
          {(['black', 'white'] as const).map((side, i) => {
            const teamId = side === 'black' ? g.black_team_id : g.white_team_id
            const forfeited = side === 'black' ? g.black_forfeit : g.white_forfeit
            const score = totals ? teamLine(totals, teamId).points : 0
            const r = result(teamId)
            return (
              <div key={side} className={cx(i === 1 && 'order-3')}>
                <SideChip side={side} />
                <p className="mt-1 truncate font-bold">{teamName(teams, teamId)}</p>
                <p className="tabular text-5xl font-black">
                  {g.status === 'forfeit' ? (forfeited ? '몰수' : '–') : score}
                </p>
                {g.status === 'live' && totals && (
                  <p className="text-xs text-slate-400">팀파울 {teamFouls(totals, teamId, quarter)}</p>
                )}
                {r && (
                  <p className="mt-1 text-sm">
                    <b className={r.result === 'W' ? 'text-accent-200' : 'text-slate-300'}>
                      {r.result === 'W' ? '승' : r.result === 'D' ? '무' : '패'}
                    </b>
                    {d.schedule.kind === 'regular' && (
                      <span className="text-slate-400"> · 승점 {r.league_points}</span>
                    )}
                  </p>
                )}
                {teamId && isDoublePoints(entriesOf(teamId).length) && (
                  <div className="mt-1">
                    <DoubleBadge />
                  </div>
                )}
              </div>
            )
          })}
          <div className="order-2 text-sm text-slate-400">
            {g.status === 'live' ? (
              <span className="font-bold text-red-400">LIVE · {quarterLabel(quarter, g.quarters)}</span>
            ) : (
              'vs'
            )}
          </div>
        </div>
        {g.shootout_winner_team_id && (
          <p className="mt-2 text-center text-sm text-accent-200">
            승부 자유투 승리: {teamName(teams, g.shootout_winner_team_id)}
          </p>
        )}
        {g.status === 'live' && (
          <div className="mt-3 flex flex-wrap justify-center gap-2 text-xs text-slate-300">
            {(['black', 'white'] as const).map((s) => {
              const row = state?.sides.find((x) => x.side === s)
              const online = state?.presence.some((p) => p.role === 'recorder' && p.side === s)
              return (
                <span key={s} className="rounded-full bg-white/10 px-2 py-1">
                  {sideLabel(s)} 기록자:{' '}
                  {row ? (row.finished_at ? '기록 종료' : online ? '기록 중' : '연결 끊김') : '대기'}
                </span>
              )
            })}
          </div>
        )}
      </section>

      {/* 기록 시작 */}
      {canStart && (
        <Card>
          {mySide && g.status === 'live' ? (
            <Link
              to={`/games/${g.id}/record?side=${mySide.side}`}
              className="block rounded-xl bg-brand-700 py-4 text-center text-lg font-bold text-white"
            >
              {sideLabel(mySide.side)} 기록 이어서 하기
            </Link>
          ) : (
            <>
              <Button
                size="lg"
                className="w-full"
                onClick={() => setStartOpen(true)}
                disabled={!isToday && !isAdmin}
              >
                기록 시작하기
              </Button>
              {typeof navigator !== 'undefined' && !('wakeLock' in navigator) && (
                <p className="mt-2 text-center text-sm text-amber-700">
                  이 기기는 화면 꺼짐 방지를 지원하지 않습니다. 경기 중에는 설정에서 자동 잠금을 꺼 주세요.
                </p>
              )}
              {!isToday && (
                <p className="mt-2 text-center text-sm text-slate-500">
                  {isAdmin
                    ? '관리자는 경기 당일이 아니어도 시작할 수 있습니다.'
                    : '경기 당일에 기록을 시작할 수 있습니다.'}
                </p>
              )}
            </>
          )}
        </Card>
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
      <p className="mb-3 text-sm text-slate-500">
        한 경기에는 팀당 기록자 1명이며 경기 중 교대하지 않습니다.
      </p>
      <div className="grid grid-cols-2 gap-3">
        {(['black', 'white'] as const).map((side) => {
          const taken = sides.find((s) => s.side === side)
          const mine = taken?.recorder_user_id === userId
          const teamId = side === 'black' ? blackId : whiteId
          return (
            <button
              key={side}
              type="button"
              disabled={(!!taken && !mine) || busy !== null}
              onClick={() => void choose(side)}
              className={cx(
                'flex min-h-28 flex-col items-center justify-center gap-1 rounded-2xl p-3 ring-2 disabled:opacity-50',
                side === 'black'
                  ? 'bg-team-black text-white ring-slate-700'
                  : 'bg-white text-slate-900 ring-slate-300',
              )}
            >
              <span className="text-sm opacity-80">{sideLabel(side)}</span>
              <span className="text-lg font-black">{teamName(teams as never, teamId)}</span>
              <span className="text-xs">
                {busy === side
                  ? '여는 중…'
                  : taken
                    ? mine
                      ? '내가 기록 중 — 이어서'
                      : `기록 중${taken.recorder_player_id ? ` (${pname(taken.recorder_player_id)})` : ''}`
                    : '선택 가능'}
              </span>
            </button>
          )
        })}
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
