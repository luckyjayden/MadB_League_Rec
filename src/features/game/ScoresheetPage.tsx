/**
 * 기록지 (정의서 4장). 모바일 가로 전체화면: 상단 메뉴 1줄, 왼쪽 6×9 입력 그리드, 오른쪽 합산 영역.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '@/app/AuthContext'
import { useDraftPicks, usePlayers, useScheduleDetail, useSeasonBundle } from '@/application/queries'
import { useRecorder } from '@/application/recording/useRecorder'
import type { RecorderEngine, RecorderState } from '@/application/recording/recorderEngine'
import type { Player, Side } from '@/application/types'
import {
  availableQuarters,
  isOvertime,
  quarterLabel,
  quarterShortLabel,
  tieResolution,
} from '@/domain/quarters'
import { STAT_SHORT_LABELS, STAT_TYPES, playerLine, teamFouls, teamLine, type StatType } from '@/domain/stats'
import { errorMessage } from '@/infrastructure/errors'
import { Button, Dialog, FullScreenMessage, InlineAlert, cx } from '@/components/ui'
import { sideLabel, teamName } from '@/components/game'
import { StatButton } from './StatButton'
import { useWakeLock } from './useWakeLock'

export function ScoresheetPage() {
  const { gameId } = useParams()
  const [params] = useSearchParams()
  const side = params.get('side') === 'white' ? 'white' : params.get('side') === 'black' ? 'black' : null
  const adminMode = params.get('admin') === '1'
  const { userId, isAdmin, loading } = useAuth()
  const { engine, state } = useRecorder(gameId, side, userId)

  if (loading) return <FullScreenMessage title="불러오는 중" loading />
  if (!side)
    return (
      <FullScreenMessage
        title="편이 선택되지 않았습니다"
        body="경기 룸에서 블랙 또는 화이트를 고른 뒤 들어오세요."
      />
    )
  if (!userId)
    return <FullScreenMessage title="로그인이 필요합니다" body="기록지는 배정된 기록자만 쓸 수 있습니다." />
  if (!engine || !state || !state.ready) return <FullScreenMessage title="기록지를 여는 중" loading />
  if (state.loadError || !state.game)
    return <FullScreenMessage title="기록지를 열 수 없습니다" body={state.loadError ?? ''} />

  const mySide = state.sides.find((s) => s.side === side)
  const allowed = (adminMode && isAdmin) || mySide?.recorder_user_id === userId
  if (!allowed) return <NotRecorder gameId={gameId!} state={state} />
  return <Scoresheet engine={engine} state={state} side={side} adminMode={adminMode && isAdmin} />
}

function NotRecorder({ gameId, state }: { gameId: string; state: RecorderState }) {
  const finalized = state.game?.status === 'finalized'
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-slate-900 p-6 text-center text-white">
      <p className="text-xl font-bold">{finalized ? '경기가 확정되었습니다' : '이 편의 기록자가 아닙니다'}</p>
      <p className="text-sm text-slate-300">
        {finalized
          ? '확정 후 기록 수정은 관리자만 할 수 있습니다.'
          : '경기 룸에서 [기록 시작하기]로 편을 먼저 선택하세요.'}
      </p>
      <Link to={`/games/${gameId}`} className="rounded-xl bg-white px-5 py-3 font-bold text-slate-900">
        경기 룸으로
      </Link>
    </div>
  )
}

function Scoresheet({
  engine,
  state,
  side,
  adminMode,
}: {
  engine: RecorderEngine
  state: RecorderState
  side: Side
  adminMode: boolean
}) {
  const game = state.game!
  const navigate = useNavigate()
  const detail = useScheduleDetail(game.schedule_id)
  const bundle = useSeasonBundle(detail.data?.schedule.season_id)
  const draft = useDraftPicks(detail.data?.schedule.season_id)
  const players = usePlayers()
  const { profile } = useAuth()
  useWakeLock(true)

  const myTeam = side === 'black' ? game.black_team_id : game.white_team_id
  const oppTeam = side === 'black' ? game.white_team_id : game.black_team_id
  const oppSide: Side = side === 'black' ? 'white' : 'black'
  const playerById = useMemo(() => new Map((players.data ?? []).map((p) => [p.id, p])), [players.data])

  // 우리 팀 엔트리(번호순). 엔트리가 없으면 팀 선수단 전체
  const roster = useMemo(() => {
    const entries = (detail.data?.entries ?? [])
      .filter((e) => e.game_id === game.id && e.team_id === myTeam)
      .sort((a, b) => a.entry_no - b.entry_no)
    if (entries.length) return entries.map((e) => ({ id: e.player_id, no: e.entry_no }))
    return (draft.data ?? [])
      .filter((d) => d.team_id === myTeam)
      .map((d, i) => ({ id: d.player_id, no: i + 1 }))
  }, [detail.data, draft.data, game.id, myTeam])

  const lineupFor = useCallback(
    (q: number) =>
      (detail.data?.lineups ?? [])
        .filter((l) => l.game_id === game.id && l.team_id === myTeam && l.quarter === q)
        .map((l) => l.player_id)
        .sort(
          (a, b) => (roster.find((r) => r.id === a)?.no ?? 99) - (roster.find((r) => r.id === b)?.no ?? 99),
        ),
    [detail.data, game.id, myTeam, roster],
  )

  // 처음 열었는데 코트 위 선수가 비어 있으면 제출 명단(없으면 엔트리 1~5번)으로 채운다
  useEffect(() => {
    if (state.onCourt.length || !roster.length || !detail.data) return
    const q = state.quarter
    const sub = q <= game.quarters ? lineupFor(q) : []
    engine.setSideState(q, sub.length ? sub : roster.slice(0, 5).map((r) => r.id))
  }, [state.onCourt.length, roster, detail.data, state.quarter, game.quarters, lineupFor, engine])

  const [subSlot, setSubSlot] = useState<number | null>(null)
  const [quarterOpen, setQuarterOpen] = useState(false)
  const [lineupOpen, setLineupOpen] = useState(false)
  const [finishOpen, setFinishOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const totals = state.totals
  const blackScore = teamLine(totals, game.black_team_id).points
  const whiteScore = teamLine(totals, game.white_team_id).points
  const myLine = teamLine(totals, myTeam)
  const quarter = state.quarter
  const quarters = availableQuarters(game.quarters, game.overtime_count)
  const opponentRecorder = state.presence.some((p) => p.role === 'recorder' && p.side === oppSide)
  const oppSideRow = state.sides.find((s) => s.side === oppSide)
  const mySideRow = state.sides.find((s) => s.side === side)
  const names = (id: string | null | undefined) => teamName(bundle.data?.teamById ?? new Map(), id)

  const changeQuarter = (q: number) => {
    setQuarterOpen(false)
    if (q === quarter) return
    if (isOvertime(q, game.quarters)) {
      // 연장 출전 5명은 자유롭게 고른다. 우선 현재 5명을 유지하고 선택 창을 연다
      engine.setSideState(q, state.onCourt)
      setLineupOpen(true)
    } else {
      const sub = lineupFor(q)
      engine.setSideState(q, sub.length ? sub : state.onCourt)
    }
  }

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const connection =
    state.channel !== 'connected' || state.networkDown
      ? { text: `오프라인 · 미전송 ${state.pendingCount}건`, tone: 'bg-red-600 text-white' }
      : state.pendingCount > 0
        ? { text: `전송 중 ${state.pendingCount}건`, tone: 'bg-accent-200 text-slate-900' }
        : { text: '연결됨', tone: 'bg-brand-600 text-white' }

  const finishedWaiting = !!mySideRow?.finished_at && game.status === 'live'

  return (
    <div
      className="scoresheet fixed inset-0 flex flex-col bg-slate-100 text-slate-900"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 세로 화면 안내 */}
      <div className="pointer-events-auto fixed inset-0 z-50 hidden flex-col items-center justify-center gap-3 bg-slate-900 p-6 text-center text-white portrait:flex">
        <svg width="56" height="56" viewBox="0 0 24 24" aria-hidden="true" className="animate-pulse">
          <rect
            x="7"
            y="2"
            width="10"
            height="20"
            rx="2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            transform="rotate(90 12 12)"
          />
        </svg>
        <p className="text-xl font-bold">가로로 돌려주세요</p>
        <p className="text-sm text-slate-300">
          기록지는 가로 화면에서 씁니다. 홈 화면에 추가해 열면 주소창 없이 넓게 쓸 수 있습니다.
        </p>
        <Link to={`/games/${game.id}`} className="mt-2 text-sm underline">
          경기 룸으로
        </Link>
      </div>

      {/* 메뉴 라인 */}
      <header
        className="flex h-10 shrink-0 items-center gap-1.5 bg-slate-900 px-2 text-white"
        role="toolbar"
        aria-label="기록지 메뉴"
      >
        <span className="max-w-24 truncate text-xs text-slate-300" title="기록자">
          {adminMode ? '관리자 정정' : (profile?.display_name ?? '기록자')}
        </span>
        <div
          className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-sm font-bold"
          aria-label={`블랙 ${blackScore} 대 화이트 ${whiteScore}`}
        >
          <span className="text-[10px] font-normal text-slate-300">블랙</span>
          <span className="tabular text-base">{String(blackScore).padStart(2, '0')}</span>
          <span className="text-slate-400">vs</span>
          <span className="tabular text-base">{String(whiteScore).padStart(2, '0')}</span>
          <span className="text-[10px] font-normal text-slate-300">화이트</span>
        </div>
        <MenuButton
          onClick={() => setQuarterOpen(true)}
          label={`쿼터: ${quarterLabel(quarter, game.quarters)}`}
        >
          {quarterShortLabel(quarter, game.quarters)} ▾
        </MenuButton>
        <MenuButton onClick={() => setLineupOpen(true)} label="선수 교체">
          교체
        </MenuButton>
        <MenuButton onClick={() => void engine.undo()} label="실행 취소" disabled={!engine.undoTarget()}>
          ↶ 취소
        </MenuButton>
        <span
          className={cx('ml-auto rounded px-1.5 py-0.5 text-[11px] font-bold', connection.tone)}
          role="status"
          aria-live="polite"
        >
          {connection.text}
        </span>
        {!adminMode && (
          <span
            className={cx(
              'rounded px-1.5 py-0.5 text-[11px]',
              oppSideRow
                ? opponentRecorder
                  ? 'bg-white/10 text-slate-200'
                  : 'bg-red-900 text-red-100'
                : 'bg-white/10 text-slate-400',
            )}
            role="status"
          >
            {oppSideRow
              ? opponentRecorder
                ? '상대 기록자 연결됨'
                : '상대 기록자 연결 끊김'
              : '상대 기록자 미접속'}
          </span>
        )}
        {adminMode ? (
          <MenuButton onClick={() => navigate(`/games/${game.id}`)} label="정정 마치기" strong>
            완료
          </MenuButton>
        ) : (
          <MenuButton onClick={() => setFinishOpen(true)} label="기록 종료" strong>
            기록 종료
          </MenuButton>
        )}
      </header>

      {state.notices.length > 0 && (
        <div className="absolute left-1/2 top-11 z-40 flex -translate-x-1/2 flex-col gap-1">
          {state.notices.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => engine.dismissNotice(n.id)}
              className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white shadow-lg"
            >
              {n.text} ✕
            </button>
          ))}
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-1.5 p-1.5">
        {/* 입력 그리드 6행 × 9열 */}
        <div
          className="grid min-w-0 flex-[3] grid-cols-[minmax(76px,1.25fr)_repeat(8,minmax(44px,1fr))] grid-rows-[22px_repeat(5,minmax(44px,1fr))] gap-1"
          role="grid"
          aria-label="기록 입력"
        >
          <div className="flex items-center px-1 text-[11px] font-bold text-slate-500" role="columnheader">
            {sideLabel(side)} · {names(myTeam)}
          </div>
          {STAT_TYPES.map((s) => (
            <div
              key={s}
              role="columnheader"
              className="flex items-center justify-center text-[12px] font-bold text-slate-600"
            >
              {STAT_SHORT_LABELS[s]}
            </div>
          ))}
          {Array.from({ length: 5 }, (_, slot) => {
            const pid = state.onCourt[slot]
            const p = pid ? playerById.get(pid) : undefined
            const line = pid && myTeam ? playerLine(totals, myTeam, pid) : null
            return (
              <PlayerRow
                key={slot}
                slot={slot}
                player={p}
                entryNo={roster.find((r) => r.id === pid)?.no}
                line={line}
                points={line?.points ?? 0}
                onPlayerTap={() => setSubSlot(slot)}
                onStat={(stat, delta) => {
                  if (pid) void engine.record(pid, stat, delta)
                }}
              />
            )
          })}
        </div>

        {/* 합산 영역 */}
        <aside className="flex w-[24%] min-w-[150px] max-w-[240px] flex-col gap-1.5" aria-label="합산">
          <div className="grid grid-cols-2 gap-1.5">
            <ScoreBox
              label="블랙"
              name={names(game.black_team_id)}
              score={blackScore}
              fouls={teamFouls(totals, game.black_team_id, quarter)}
              dark
              mine={side === 'black'}
            />
            <ScoreBox
              label="화이트"
              name={names(game.white_team_id)}
              score={whiteScore}
              fouls={teamFouls(totals, game.white_team_id, quarter)}
              mine={side === 'white'}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-auto rounded-lg bg-white p-1.5 ring-1 ring-slate-200">
            <p className="mb-1 text-[11px] font-bold text-slate-500">
              우리 팀 합계 · {quarterShortLabel(quarter, game.quarters)} 팀파울{' '}
              {teamFouls(totals, myTeam, quarter)}
            </p>
            <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[12px]">
              <dt className="text-slate-500">득점</dt>
              <dd className="tabular text-right font-black">{myLine.points}</dd>
              {STAT_TYPES.map((s) => (
                <div key={s} className="contents">
                  <dt className="text-slate-500">{STAT_SHORT_LABELS[s]}</dt>
                  <dd className="tabular text-right font-bold">{myLine[s]}</dd>
                </div>
              ))}
            </dl>
            {oppTeam && (
              <p className="mt-1 text-[11px] text-slate-400">
                상대 {names(oppTeam)} {teamLine(totals, oppTeam).points}점 (읽기 전용)
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* 쿼터 선택 */}
      <Dialog open={quarterOpen} title="쿼터 바꾸기" onClose={() => setQuarterOpen(false)}>
        <p className="mb-3 text-sm text-slate-500">
          쿼터를 바꾸면 제출된 쿼터별 출전 명단대로 5명이 자동 배치되고 팀파울은 0부터 셉니다.
        </p>
        <div className="grid grid-cols-3 gap-2">
          {quarters.map((q) => (
            <Button
              key={q}
              variant={q === quarter ? 'primary' : 'secondary'}
              onClick={() => changeQuarter(q)}
            >
              {quarterLabel(q, game.quarters)}
            </Button>
          ))}
        </div>
        <OvertimeControls
          engine={engine}
          state={state}
          blackScore={blackScore}
          whiteScore={whiteScore}
          onDone={() => setQuarterOpen(false)}
        />
      </Dialog>

      {/* 선수 교체(한 칸) */}
      <Dialog open={subSlot !== null} title="선수 교체" onClose={() => setSubSlot(null)}>
        <p className="mb-2 text-sm text-slate-500">
          기록은 칸이 아니라 선수에게 쌓입니다. 바꿔 넣을 선수를 고르세요.
        </p>
        <div className="grid grid-cols-2 gap-2">
          {roster
            .filter((r) => !state.onCourt.includes(r.id))
            .map((r) => (
              <Button
                key={r.id}
                variant="secondary"
                onClick={() => {
                  const next = [...state.onCourt]
                  next[subSlot!] = r.id
                  engine.setSideState(quarter, next)
                  setSubSlot(null)
                }}
              >
                {r.no}. {playerById.get(r.id)?.name ?? '선수'}
              </Button>
            ))}
        </div>
        {roster.filter((r) => !state.onCourt.includes(r.id)).length === 0 && (
          <p className="text-sm text-slate-500">교체할 선수가 없습니다.</p>
        )}
      </Dialog>

      {/* 출전 5명 선택 (교체·연장) */}
      {lineupOpen && (
        <LineupPicker
          open
          roster={roster}
          playerById={playerById}
          current={state.onCourt}
          title={
            isOvertime(quarter, game.quarters)
              ? `${quarterLabel(quarter, game.quarters)} 출전 5명`
              : '출전 선수 바꾸기'
          }
          onClose={() => setLineupOpen(false)}
          onSave={(ids) => {
            engine.setSideState(quarter, ids)
            setLineupOpen(false)
          }}
        />
      )}

      {/* 기록 종료 */}
      <Dialog
        open={finishOpen || finishedWaiting || game.status === 'finalized'}
        title={
          game.status === 'finalized' ? '경기 확정' : finishedWaiting ? '상대 기록 종료 대기 중' : '기록 종료'
        }
        onClose={() => setFinishOpen(false)}
        footer={
          game.status === 'finalized' ? (
            <Button onClick={() => navigate(`/games/${game.id}`)}>경기 결과 보기</Button>
          ) : finishedWaiting ? (
            <Button variant="secondary" loading={busy} onClick={() => void run(() => engine.reopen())}>
              기록 종료 취소하고 계속 기록
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setFinishOpen(false)}>
                계속 기록
              </Button>
              <Button
                variant="danger"
                loading={busy}
                onClick={() =>
                  void run(async () => {
                    await engine.finish()
                    setFinishOpen(false)
                  })
                }
              >
                기록 종료
              </Button>
            </>
          )
        }
      >
        <p className="tabular mb-2 text-center text-3xl font-black">
          블랙 {blackScore} : {whiteScore} 화이트
        </p>
        {game.status === 'finalized' ? (
          <InlineAlert tone="success">
            양 팀 기록이 모두 종료되어 경기가 확정되었습니다. 이후 수정은 관리자만 할 수 있습니다.
          </InlineAlert>
        ) : finishedWaiting ? (
          <InlineAlert tone="info">
            우리 편 기록을 종료했습니다. 상대 기록자도 종료하면 경기가 확정됩니다.
          </InlineAlert>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              경기가 끝났다면 기록을 종료하세요. 양 팀 기록자가 모두 종료해야 확정됩니다.
              {state.pendingCount > 0 && ` 미전송 기록 ${state.pendingCount}건을 먼저 보냅니다.`}
            </p>
            {blackScore === whiteScore && (
              <InlineAlert tone="warn">
                {tieResolution(game.kind, game.overtime_count) === 'overtime'
                  ? '동점입니다. 쿼터 메뉴에서 연장을 추가하세요.'
                  : tieResolution(game.kind, game.overtime_count) === 'draw'
                    ? '연장까지 동점이면 무승부로 확정됩니다.'
                    : '동점입니다. 재연장을 하거나 쿼터 메뉴에서 승부 자유투 승자를 입력하세요.'}
              </InlineAlert>
            )}
          </>
        )}
        {error && (
          <div className="mt-2">
            <InlineAlert>{error}</InlineAlert>
          </div>
        )}
      </Dialog>
    </div>
  )
}

function MenuButton({
  children,
  onClick,
  label,
  disabled,
  strong,
}: {
  children: React.ReactNode
  onClick: () => void
  label: string
  disabled?: boolean
  strong?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cx(
        'h-8 min-w-11 shrink-0 rounded-md px-2 text-[13px] font-bold disabled:opacity-40',
        strong ? 'bg-red-600 text-white' : 'bg-white/15 text-white active:bg-white/30',
      )}
    >
      {children}
    </button>
  )
}

function PlayerRow({
  slot,
  player,
  entryNo,
  line,
  points,
  onPlayerTap,
  onStat,
}: {
  slot: number
  player: Player | undefined
  entryNo: number | undefined
  line: ReturnType<typeof playerLine> | null
  points: number
  onPlayerTap: () => void
  onStat: (stat: StatType, delta: 1 | -1) => void
}) {
  const name = player?.name ?? `선수${slot + 1}`
  return (
    <>
      <button
        type="button"
        onClick={onPlayerTap}
        aria-label={`${name} — 눌러서 교체`}
        className="flex min-h-11 min-w-0 flex-col justify-center rounded-lg bg-white px-1.5 text-left ring-1 ring-slate-200 active:bg-slate-100"
      >
        <span className="flex items-baseline gap-1">
          <span className="tabular text-[11px] font-bold text-slate-400">
            {player?.jersey_number ? `#${player.jersey_number}` : (entryNo ?? '')}
          </span>
          <span className="truncate text-[14px] font-bold">{name}</span>
        </span>
        <span className="tabular text-[11px] text-slate-500">{points}점</span>
      </button>
      {STAT_TYPES.map((s) => (
        <StatButton
          key={s}
          value={line?.[s] ?? 0}
          label={`${name} ${STAT_SHORT_LABELS[s]}`}
          disabled={!player}
          onChange={(d) => onStat(s, d)}
        />
      ))}
    </>
  )
}

function ScoreBox({
  label,
  name,
  score,
  fouls,
  dark,
  mine,
}: {
  label: string
  name: string
  score: number
  fouls: number
  dark?: boolean
  mine?: boolean
}) {
  return (
    <div
      className={cx(
        'rounded-lg p-1.5 text-center ring-1',
        dark ? 'bg-team-black text-white ring-slate-700' : 'bg-white text-slate-900 ring-slate-300',
        mine && 'ring-2 ring-brand-500',
      )}
    >
      <p className="text-[10px] opacity-70">
        {label}
        {mine ? ' · 우리' : ''}
      </p>
      <p className="truncate text-[11px] font-bold">{name}</p>
      <p className="tabular text-3xl font-black leading-none">{score}</p>
      <p className="mt-0.5 text-[10px] opacity-80">팀파울 {fouls}</p>
    </div>
  )
}

function OvertimeControls({
  engine,
  state,
  blackScore,
  whiteScore,
  onDone,
}: {
  engine: RecorderEngine
  state: RecorderState
  blackScore: number
  whiteScore: number
  onDone: () => void
}) {
  const game = state.game!
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lastQuarter = game.quarters + game.overtime_count
  if (blackScore !== whiteScore || state.quarter !== lastQuarter) return null
  const res = tieResolution(game.kind, game.overtime_count)
  if (res === 'draw')
    return (
      <p className="mt-3 text-sm text-slate-500">
        정규 경기는 연장 1회까지입니다. 연장까지 동점이면 무승부입니다.
      </p>
    )
  const act = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      onDone()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-4 rounded-xl bg-accent-50 p-3 ring-1 ring-accent-200">
      <p className="mb-2 text-sm font-bold">동점입니다</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="accent" loading={busy} onClick={() => void act(() => engine.addOvertime())}>
          {game.overtime_count === 0 ? '연장 추가' : '재연장 추가'}
        </Button>
        {res === 'overtime_or_shootout' &&
          (['black', 'white'] as const).map((s) => {
            const teamId = s === 'black' ? game.black_team_id : game.white_team_id
            return (
              <Button
                key={s}
                variant={game.shootout_winner_team_id === teamId ? 'primary' : 'secondary'}
                loading={busy}
                onClick={() => void act(() => engine.setShootoutWinner(teamId))}
              >
                승부 자유투 승자: {sideLabel(s)}
              </Button>
            )
          })}
      </div>
      {res === 'overtime_or_shootout' && (
        <p className="mt-2 text-xs text-slate-500">승부 자유투 득점은 경기 점수에 넣지 않습니다.</p>
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  )
}

function LineupPicker({
  open,
  roster,
  playerById,
  current,
  title,
  onClose,
  onSave,
}: {
  open: boolean
  roster: { id: string; no: number }[]
  playerById: Map<string, Player>
  current: string[]
  title: string
  onClose: () => void
  onSave: (ids: string[]) => void
}) {
  const [picked, setPicked] = useState<string[]>(current)
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 5 ? p : [...p, id]))
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            닫기
          </Button>
          <Button onClick={() => onSave(picked)} disabled={picked.length === 0}>
            {picked.length}명으로 저장
          </Button>
        </>
      }
    >
      <p className="mb-2 text-sm text-slate-500">최대 5명. 누른 순서대로 위에서부터 배치됩니다.</p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {roster.map((r) => {
          const on = picked.includes(r.id)
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(r.id)}
              className={cx(
                'min-h-11 rounded-xl px-2 text-sm font-semibold ring-1',
                on ? 'bg-brand-700 text-white ring-brand-800' : 'bg-white ring-slate-300',
              )}
            >
              {on ? `${picked.indexOf(r.id) + 1}✓ ` : `${r.no}. `}
              {playerById.get(r.id)?.name ?? '선수'}
            </button>
          )
        })}
      </div>
    </Dialog>
  )
}
