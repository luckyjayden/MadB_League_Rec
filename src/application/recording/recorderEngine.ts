/**
 * 기록 엔진 (정의서 5장 "끊김과 재연결").
 * 1. 입력은 화면에 먼저 반영(낙관적 업데이트)하고 IndexedDB 대기열에 저장한다.
 * 2. 온라인이면 순서대로 서버에 보내고, ACK(applied/duplicate) 받은 것만 대기열에서 지운다.
 * 3. 실패·오프라인이면 남겨 두고 재시도한다. 재연결하면 대기열을 보낸 뒤 서버 스냅샷과 맞춘다.
 * 4. 서버는 (device_id, device_seq)로 중복을 거른다.
 * 기록자가 아닌 관전자(side = null)는 스냅샷 + 실시간 이벤트만 받는다.
 */
import type { Backend, ChannelStatus, PresenceMeta } from '@/infrastructure/backend'
import { isNetworkError, errorMessage } from '@/infrastructure/errors'
import type { EventQueue, QueuedEvent } from '@/infrastructure/offline/eventQueue'
import { computeTotals, findLastUndoable, playerLine, type GameTotals, type StatType } from '@/domain/stats'
import type { Game, GameSide, GameSnapshot, ServerStatEvent, Side } from '../types'

export interface Notice {
  id: number
  kind: 'error' | 'info'
  text: string
}

export interface RecorderState {
  ready: boolean
  loadError: string | null
  game: Game | null
  sides: GameSide[]
  /** 서버 반영 이벤트 + 미전송 이벤트(입력 순) */
  events: (ServerStatEvent | QueuedEvent)[]
  pendingCount: number
  totals: GameTotals
  channel: ChannelStatus
  /** 마지막 전송 시도가 네트워크 오류였는지 */
  networkDown: boolean
  flushing: boolean
  presence: PresenceMeta[]
  notices: Notice[]
  /** 기록자의 현재 쿼터·코트 위 5명 (서버 반영 전에도 즉시 바뀜) */
  quarter: number
  onCourt: string[]
}

export interface RecorderOptions {
  backend: Backend
  gameId: string
  /** 기록자면 맡은 편, 관전자면 null */
  side: Side | null
  userId: string | null
  queue?: EventQueue | null
  /** 재시도 지연(ms) — 테스트에서 줄인다 */
  retryDelays?: number[]
}

const BATCH = 50
const REJECT_TEXT: Record<string, string> = {
  BELOW_ZERO: '0보다 작게 만들 수 없어 반영하지 않았습니다',
  FORBIDDEN: '기록 권한이 없어 반영하지 않았습니다 (경기 종료 또는 편 점유 해제)',
  INVALID_QUARTER: '쿼터 범위를 벗어난 입력이라 반영하지 않았습니다',
  PLAYER_NOT_IN_TEAM: '팀 소속이 아닌 선수의 입력이라 반영하지 않았습니다',
  ALREADY_UNDONE: '이미 취소된 입력입니다',
}

export class RecorderEngine {
  private state: RecorderState
  private listeners = new Set<() => void>()
  private serverEvents = new Map<string, ServerStatEvent>()
  private serverOrder: string[] = []
  private pending: QueuedEvent[] = []
  /** 이 기기의 기록 대기열 기기 ID (되돌리기 대상 판별) */
  private deviceId: string | null = null
  private unsubscribe: (() => void) | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private retryIndex = 0
  private flushPromise: Promise<void> | null = null
  private sideStateDirty = false
  private stopped = false
  private noticeId = 0
  private readonly retryDelays: number[]
  private readonly onOnline = () => {
    void this.flush()
  }

  constructor(private readonly opts: RecorderOptions) {
    this.retryDelays = opts.retryDelays ?? [1000, 2000, 4000, 8000, 10000]
    this.state = {
      ready: false,
      loadError: null,
      game: null,
      sides: [],
      events: [],
      pendingCount: 0,
      totals: computeTotals([]),
      channel: 'connecting',
      networkDown: false,
      flushing: false,
      presence: [],
      notices: [],
      quarter: 1,
      onCourt: [],
    }
  }

  // ── 구독 (React useSyncExternalStore) ─────────────────────────
  getState = (): RecorderState => this.state
  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  private set(patch: Partial<RecorderState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  get isRecorder(): boolean {
    return this.opts.side !== null && !!this.opts.queue
  }

  get myTeamId(): string | null {
    const g = this.state.game
    if (!g || !this.opts.side) return null
    return this.opts.side === 'black' ? g.black_team_id : g.white_team_id
  }

  // ── 시작/종료 ────────────────────────────────────────────────
  async start(): Promise<void> {
    const { backend, gameId, side, userId } = this.opts
    if (this.opts.queue) {
      this.deviceId = await this.opts.queue.deviceId()
      this.pending = await this.opts.queue.list(gameId)
    }
    const presence: PresenceMeta | undefined = userId
      ? { userId, role: side ? 'recorder' : 'viewer', side }
      : undefined
    this.unsubscribe = backend.subscribeGame(
      gameId,
      {
        onEvents: (events) => this.mergeServerEvents(events),
        onGameChange: () => void this.reloadSnapshot(),
        onStatus: (channel) => {
          this.set({ channel })
          if (channel === 'connected') void this.flush()
        },
        onPresence: (presence) => this.set({ presence }),
      },
      presence,
    )
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline)
      window.addEventListener('madb-online', this.onOnline)
    }
    await this.reloadSnapshot(true)
    void this.flush()
  }

  stop(): void {
    this.stopped = true
    this.unsubscribe?.()
    if (this.retryTimer) clearTimeout(this.retryTimer)
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline)
      window.removeEventListener('madb-online', this.onOnline)
    }
  }

  // ── 스냅샷·이벤트 병합 ────────────────────────────────────────
  async reloadSnapshot(initial = false): Promise<void> {
    try {
      const snap = await this.opts.backend.rpc<GameSnapshot>('get_game_snapshot', {
        p_game_id: this.opts.gameId,
      })
      if (!snap?.game) {
        this.set({ loadError: '경기를 찾을 수 없습니다', ready: true })
        return
      }
      this.serverEvents = new Map(snap.events.map((e) => [e.id, e]))
      this.serverOrder = snap.events.map((e) => e.id)
      const mySide = snap.sides.find((s) => s.side === this.opts.side)
      const patch: Partial<RecorderState> = {
        game: snap.game,
        sides: snap.sides,
        ready: true,
        loadError: null,
      }
      // 서버의 쿼터·코트 상태는 처음 들어올 때, 또는 연장 추가 등 서버가 바꿨을 때 받아들인다
      if (mySide && (initial || (!this.sideStateDirty && mySide.current_quarter !== this.state.quarter))) {
        patch.quarter = mySide.current_quarter
        if (mySide.on_court.length || initial) patch.onCourt = mySide.on_court
      }
      this.set(patch)
      this.recompute()
    } catch (e) {
      if (initial && !this.state.game) this.set({ loadError: errorMessage(e), ready: true })
      else this.set({ networkDown: isNetworkError(e) || this.state.networkDown })
    }
  }

  private mergeServerEvents(events: ServerStatEvent[]) {
    let changed = false
    for (const e of events) {
      if (e.game_id !== this.opts.gameId) continue
      if (this.serverEvents.has(e.id)) {
        // 응답으로 먼저 넣은 내 입력은 서버 값(기록자·시각)으로 바꾸되 순서는 그대로 둔다
        this.serverEvents.set(e.id, e)
        continue
      }
      this.serverEvents.set(e.id, e)
      this.serverOrder.push(e.id)
      changed = true
    }
    if (changed) this.recompute()
  }

  private recompute() {
    const server = this.serverOrder.map((id) => this.serverEvents.get(id)!).filter(Boolean)
    const pending = this.pending.filter((p) => !this.serverEvents.has(p.id))
    const events = [...server, ...pending]
    this.set({ events, pendingCount: pending.length, totals: computeTotals(events) })
  }

  // ── 입력 ─────────────────────────────────────────────────────
  /** 탭 +1 / 길게 누르기 −1. 0 아래로 내려가면 false */
  async record(playerId: string, stat: StatType, delta: 1 | -1): Promise<boolean> {
    const team = this.myTeamId
    if (!this.isRecorder || !team) return false
    if (delta === -1 && playerLine(this.state.totals, team, playerId)[stat] <= 0) return false
    const ev = await this.opts.queue!.enqueue({
      game_id: this.opts.gameId,
      team_id: team,
      player_id: playerId,
      stat,
      delta,
      quarter: this.state.quarter,
      undo_of: null,
    })
    this.pending.push(ev)
    this.recompute()
    void this.flush()
    return true
  }

  /**
   * 실행 취소 대상: 이 기기 또는 내 계정이 우리 팀에 입력한 마지막 유효 입력.
   * 서버 반영(ACK) 뒤에도 같은 기준이어야 한다 — 대기열이 비면 판별이 바뀌어
   * 방금 입력이 아니라 예전 입력을 되돌리던 오류가 있었다.
   */
  undoTarget(): (ServerStatEvent | QueuedEvent) | null {
    const team = this.myTeamId
    if (!team) return null
    const userId = this.opts.userId
    return findLastUndoable(
      this.state.events,
      (e) =>
        e.team_id === team &&
        ((this.deviceId !== null && e.device_id === this.deviceId) ||
          (!!userId && 'recorder_user_id' in e && e.recorder_user_id === userId)),
    )
  }

  async undo(): Promise<boolean> {
    const target = this.undoTarget()
    const team = this.myTeamId
    if (!target || !team || !this.isRecorder) return false
    if (target.delta === 1 && playerLine(this.state.totals, team, target.player_id)[target.stat] <= 0)
      return false
    const ev = await this.opts.queue!.enqueue({
      game_id: this.opts.gameId,
      team_id: team,
      player_id: target.player_id,
      stat: target.stat,
      delta: -target.delta,
      quarter: target.quarter,
      undo_of: target.id,
    })
    this.pending.push(ev)
    this.recompute()
    void this.flush()
    return true
  }

  // ── 전송 ─────────────────────────────────────────────────────
  flush(): Promise<void> {
    if (!this.isRecorder) return Promise.resolve()
    this.flushPromise ??= this.doFlush().finally(() => {
      this.flushPromise = null
    })
    return this.flushPromise
  }

  private async doFlush(): Promise<void> {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    const hadBacklog = this.pending.length > 0 && this.state.networkDown
    this.set({ flushing: true })
    try {
      while (!this.stopped && this.pending.length) {
        const batch = this.pending.slice(0, BATCH)
        const acks = await this.opts.backend.rpc<{ id: string; status: string; reason?: string }[]>(
          'apply_stat_events',
          {
            p_events: batch.map((e) => ({
              id: e.id,
              game_id: e.game_id,
              team_id: e.team_id,
              player_id: e.player_id,
              stat: e.stat,
              delta: e.delta,
              quarter: e.quarter,
              device_id: e.device_id,
              device_seq: e.device_seq,
              client_created_at: e.client_created_at,
              undo_of: e.undo_of,
            })),
          },
        )
        const ackById = new Map(acks.map((a) => [a.id, a]))
        const done: QueuedEvent[] = []
        let rejected = false
        for (const e of batch) {
          const ack = ackById.get(e.id)
          if (!ack) continue
          done.push(e)
          if (ack.status === 'applied' || ack.status === 'duplicate') {
            if (!this.serverEvents.has(e.id) && ack.status === 'applied') {
              this.serverEvents.set(e.id, { ...e, recorder_user_id: this.opts.userId })
              this.serverOrder.push(e.id)
            }
          } else {
            rejected = true
            this.notify(
              'error',
              REJECT_TEXT[ack.reason ?? ''] ??
                `입력 하나가 반영되지 않았습니다 (${ack.reason ?? '알 수 없음'})`,
            )
          }
        }
        await this.opts.queue!.remove(done.map((e) => e.device_seq))
        const doneIds = new Set(done.map((e) => e.id))
        this.pending = this.pending.filter((p) => !doneIds.has(p.id))
        this.retryIndex = 0
        this.set({ networkDown: false })
        this.recompute()
        if (rejected) await this.reloadSnapshot()
        if (done.length === 0) break
      }
      if (this.sideStateDirty) await this.pushSideState()
      // 재연결 후 밀린 이벤트를 다 보냈으면 서버 스냅샷과 화면 값을 맞춘다
      if (hadBacklog) await this.reloadSnapshot()
    } catch (e) {
      if (isNetworkError(e)) {
        this.set({ networkDown: true })
        this.scheduleRetry()
      } else {
        this.notify('error', errorMessage(e))
        this.scheduleRetry()
      }
    } finally {
      this.set({ flushing: false })
    }
  }

  private scheduleRetry() {
    if (this.stopped || this.retryTimer) return
    const delay = this.retryDelays[Math.min(this.retryIndex, this.retryDelays.length - 1)]!
    this.retryIndex++
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.flush()
    }, delay)
  }

  // ── 쿼터·교체 ─────────────────────────────────────────────────
  /** 화면 상태를 즉시 바꾸고 서버에 반영한다(오프라인이면 재연결 후). */
  setSideState(quarter: number, onCourt: string[]): void {
    this.sideStateDirty = true
    this.set({ quarter, onCourt })
    void this.pushSideState()
  }

  private async pushSideState(): Promise<void> {
    if (!this.opts.side) return
    const { quarter, onCourt } = this.state
    try {
      await this.opts.backend.rpc('set_side_state', {
        p_game_id: this.opts.gameId,
        p_side: this.opts.side,
        p_quarter: quarter,
        p_on_court: onCourt,
      })
      if (this.state.quarter === quarter && this.state.onCourt === onCourt) this.sideStateDirty = false
    } catch (e) {
      if (!isNetworkError(e)) {
        this.sideStateDirty = false
        this.notify('error', errorMessage(e))
      }
    }
  }

  // ── 경기 진행 ────────────────────────────────────────────────
  async addOvertime(): Promise<void> {
    await this.flush()
    await this.opts.backend.rpc('add_overtime', {
      p_game_id: this.opts.gameId,
      p_expected_count: this.state.game?.overtime_count ?? 0,
    })
    this.sideStateDirty = false
    await this.reloadSnapshot()
  }

  async setShootoutWinner(teamId: string | null): Promise<void> {
    await this.opts.backend.rpc('set_shootout_winner', { p_game_id: this.opts.gameId, p_team_id: teamId })
    await this.reloadSnapshot()
  }

  /** 기록 종료: 미전송 기록이 모두 서버에 반영된 뒤에만 */
  async finish(): Promise<'waiting' | 'finalized'> {
    await this.flush()
    if (this.pending.length)
      throw new Error(`미전송 기록 ${this.pending.length}건이 있습니다. 연결을 확인한 뒤 다시 시도하세요`)
    const r = await this.opts.backend.rpc<'waiting' | 'finalized'>('finish_side', {
      p_game_id: this.opts.gameId,
      p_side: this.opts.side,
    })
    await this.reloadSnapshot()
    return r
  }

  async reopen(): Promise<void> {
    await this.opts.backend.rpc('reopen_side', { p_game_id: this.opts.gameId, p_side: this.opts.side })
    await this.reloadSnapshot()
  }

  dismissNotice(id: number) {
    this.set({ notices: this.state.notices.filter((n) => n.id !== id) })
  }

  private notify(kind: Notice['kind'], text: string) {
    const n = { id: ++this.noticeId, kind, text }
    this.set({ notices: [...this.state.notices.slice(-4), n] })
  }
}
