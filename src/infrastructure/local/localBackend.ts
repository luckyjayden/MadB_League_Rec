/**
 * 로컬 모드 구현: 브라우저 안 PGlite(실제 마이그레이션·RLS·RPC 그대로) + BroadcastChannel 실시간 + 개발용 로그인.
 * 외부 계정 없이 전체 흐름을 개발·시연·E2E 테스트하기 위한 용도이며, 운영 배포에서는 쓰지 않는다.
 */
import { PGliteWorker } from '@electric-sql/pglite/worker'
import { types } from '@electric-sql/pglite'
import {
  assertIdent,
  type Backend,
  type ChannelStatus,
  type DevUser,
  type GameChannelHandlers,
  type PresenceMeta,
  type SelectOptions,
} from '../backend'
import { NetworkError, toBackendError } from '../errors'
import { callRpc, withActor, type TransactionalDb } from './pgliteDb'
import { bumpGeneration, localDbName, readGeneration } from './prepare'
import type { ServerStatEvent } from '@/application/types'

const USER_KEY = 'madb.dev.user'

interface QueryResult<T> {
  rows: T[]
  fields?: { name: string; dataTypeID: number }[]
}

/** PostgREST(운영)와 같은 형태로 맞춘다: date → 'YYYY-MM-DD', timestamptz → ISO 문자열, numeric → number */
function normalizeRows<T>(res: QueryResult<T>): T[] {
  const fields = res.fields ?? []
  const dateCols = fields.filter((f) => f.dataTypeID === types.DATE).map((f) => f.name)
  const tsCols = fields
    .filter((f) => f.dataTypeID === types.TIMESTAMPTZ || f.dataTypeID === types.TIMESTAMP)
    .map((f) => f.name)
  const numCols = fields.filter((f) => f.dataTypeID === types.NUMERIC).map((f) => f.name)
  if (!dateCols.length && !tsCols.length && !numCols.length) return res.rows
  return res.rows.map((row) => {
    const r = { ...(row as Record<string, unknown>) }
    for (const c of dateCols) {
      const v = r[c]
      if (v instanceof Date) {
        // PGlite는 date를 new Date('YYYY-MM-DD') = UTC 자정으로 준다
        r[c] = v.toISOString().slice(0, 10)
      }
    }
    for (const c of tsCols) if (r[c] instanceof Date) r[c] = (r[c] as Date).toISOString()
    for (const c of numCols) if (typeof r[c] === 'string') r[c] = Number(r[c])
    return r as T
  })
}
const OFFLINE_KEY = 'madb.dev.offline'
const READ_ONLY_RPC = new Set(['get_game_snapshot', 'submission_snapshot', 'is_admin', 'my_player_id'])

type Message =
  | { type: 'events'; gameId: string; events: ServerStatEvent[] }
  | { type: 'game'; gameId: string }
  | { type: 'data' }
  | { type: 'presence'; gameId: string; key: string; meta: PresenceMeta; ts: number }
  | { type: 'presence-leave'; gameId: string; key: string }

function safeSession(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

export async function createLocalBackend(): Promise<Backend> {
  const dbName = localDbName(readGeneration())
  const db = new PGliteWorker(
    new Worker(new URL('./pglite.worker.ts', import.meta.url), { type: 'module', name: 'madb-pglite' }),
    { id: dbName, meta: { name: dbName } },
  ) as unknown as TransactionalDb & { waitReady: Promise<void> }
  await db.waitReady

  const tabId = crypto.randomUUID()
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('madb-local-rt') : null
  const local = new EventTarget()
  const authListeners = new Set<(id: string | null) => void>()
  let offline = safeSession()?.getItem(OFFLINE_KEY) === '1'
  const offlineListeners = new Set<(offline: boolean) => void>()

  const publish = (msg: Message) => {
    local.dispatchEvent(new CustomEvent('msg', { detail: msg }))
    channel?.postMessage(msg)
  }
  const subscribe = (cb: (msg: Message) => void) => {
    const onLocal = (e: Event) => cb((e as CustomEvent<Message>).detail)
    const onRemote = (e: MessageEvent<Message>) => cb(e.data)
    local.addEventListener('msg', onLocal)
    channel?.addEventListener('message', onRemote)
    return () => {
      local.removeEventListener('msg', onLocal)
      channel?.removeEventListener('message', onRemote)
    }
  }

  const currentUser = () => safeSession()?.getItem(USER_KEY) ?? null
  const guard = () => {
    if (offline) throw new NetworkError()
  }

  const backend: Backend = {
    mode: 'local',

    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      guard()
      try {
        const result = await withActor(db, { userId: currentUser() }, (tx) =>
          callRpc<T>(tx, assertIdent(fn), args),
        )
        if (!READ_ONLY_RPC.has(fn)) {
          if (fn === 'apply_stat_events') {
            const acks = result as unknown as { id: string; status: string }[]
            const ids = acks.filter((a) => a.status === 'applied').map((a) => a.id)
            if (ids.length) {
              const rows = await db.query<ServerStatEvent>(
                `select id, game_id, team_id, player_id, stat, delta, quarter, device_id, device_seq, undo_of, created_at, recorder_user_id
                 from public.stat_events where id = any($1::uuid[]) order by created_at, device_seq`,
                [ids],
              )
              const byGame = new Map<string, ServerStatEvent[]>()
              for (const r of normalizeRows(rows as QueryResult<ServerStatEvent>))
                byGame.set(r.game_id, [...(byGame.get(r.game_id) ?? []), r])
              for (const [gameId, events] of byGame) publish({ type: 'events', gameId, events })
            }
          } else if (typeof args.p_game_id === 'string') {
            publish({ type: 'game', gameId: args.p_game_id })
          }
          publish({ type: 'data' })
        }
        return result
      } catch (e) {
        throw toBackendError(e)
      }
    },

    async select<T>(table: string, opts: SelectOptions = {}) {
      guard()
      const params: unknown[] = []
      const cols = (opts.columns ?? '*')
        .split(',')
        .map((c) => c.trim())
        .map((c) => (c === '*' ? '*' : assertIdent(c)))
        .join(', ')
      const where = (opts.filters ?? []).map((f) => {
        const col = assertIdent(f.col)
        if (f.op === 'is') return `${col} is null`
        params.push(f.value)
        const p = `$${params.length}`
        switch (f.op) {
          case 'eq':
            return `${col} = ${p}`
          case 'neq':
            return `${col} <> ${p}`
          case 'in':
            return `${col} = any(${p})`
          case 'gte':
            return `${col} >= ${p}`
          case 'lte':
            return `${col} <= ${p}`
          case 'gt':
            return `${col} > ${p}`
          case 'lt':
            return `${col} < ${p}`
        }
      })
      const order = (opts.order ?? []).map(
        (o) => `${assertIdent(o.col)} ${o.ascending === false ? 'desc' : 'asc'}`,
      )
      const sql = [
        `select ${cols} from public.${assertIdent(table)}`,
        where.length ? `where ${where.join(' and ')}` : '',
        order.length ? `order by ${order.join(', ')}` : '',
        opts.limit ? `limit ${Number(opts.limit)}` : '',
      ].join(' ')
      try {
        return await withActor(db, { userId: currentUser() }, async (tx) =>
          normalizeRows(await (tx.query<T>(sql, params) as Promise<QueryResult<T>>)),
        )
      } catch (e) {
        throw toBackendError(e)
      }
    },

    async getUserId() {
      return currentUser()
    },

    onAuthChange(cb) {
      authListeners.add(cb)
      return () => authListeners.delete(cb)
    },

    async signInWithKakao() {
      throw new Error('로컬 모드에서는 개발용 로그인을 사용합니다')
    },

    async signOut() {
      safeSession()?.removeItem(USER_KEY)
      authListeners.forEach((cb) => cb(null))
    },

    subscribeGame(gameId: string, handlers: GameChannelHandlers, presence?: PresenceMeta) {
      const key = `${tabId}:${presence?.userId ?? 'viewer'}`
      const members = new Map<string, { meta: PresenceMeta; ts: number }>()
      let status: ChannelStatus = 'connecting'
      const setStatus = (s: ChannelStatus) => {
        if (s === status) return
        status = s
        handlers.onStatus?.(s)
        if (s === 'connected') handlers.onGameChange?.()
      }
      const emitPresence = () => handlers.onPresence?.([...members.values()].map((m) => m.meta))
      const beat = () => {
        if (!presence || offline) return
        members.set(key, { meta: presence, ts: Date.now() })
        channel?.postMessage({
          type: 'presence',
          gameId,
          key,
          meta: presence,
          ts: Date.now(),
        } satisfies Message)
      }
      const unsub = subscribe((msg) => {
        if (offline) return
        if (msg.type === 'events' && msg.gameId === gameId) handlers.onEvents?.(msg.events)
        else if (msg.type === 'game' && msg.gameId === gameId) handlers.onGameChange?.()
        else if (msg.type === 'presence' && msg.gameId === gameId) {
          members.set(msg.key, { meta: msg.meta, ts: msg.ts })
          emitPresence()
        } else if (msg.type === 'presence-leave' && msg.gameId === gameId) {
          members.delete(msg.key)
          emitPresence()
        }
      })
      const onOffline = (o: boolean) => {
        setStatus(o ? 'disconnected' : 'connected')
        if (o) {
          members.clear()
          emitPresence()
        } else beat()
      }
      offlineListeners.add(onOffline)
      const timer = setInterval(() => {
        beat()
        const now = Date.now()
        let changed = false
        for (const [k, m] of members) {
          if (k !== key && now - m.ts > 6000) {
            members.delete(k)
            changed = true
          }
        }
        if (changed || presence) emitPresence()
      }, 2000)
      setTimeout(() => {
        setStatus(offline ? 'disconnected' : 'connected')
        beat()
        emitPresence()
      }, 0)
      return () => {
        clearInterval(timer)
        unsub()
        offlineListeners.delete(onOffline)
        channel?.postMessage({ type: 'presence-leave', gameId, key } satisfies Message)
      }
    },

    onDataChange(cb) {
      return subscribe((msg) => {
        if (msg.type === 'data' && !offline) cb()
      })
    },

    dev: {
      async users(): Promise<DevUser[]> {
        const res = await db.query<{
          id: string
          display_name: string
          is_admin: boolean
          player_name: string | null
        }>(
          `select pr.id, pr.display_name, pr.is_admin, pl.name as player_name
           from public.profiles pr left join public.players pl on pl.id = pr.player_id
           order by pr.is_admin desc, pl.name`,
        )
        return res.rows.map((r) => ({
          id: r.id,
          name: r.display_name,
          isAdmin: r.is_admin,
          playerName: r.player_name,
        }))
      },
      async signIn(userId: string) {
        safeSession()?.setItem(USER_KEY, userId)
        authListeners.forEach((cb) => cb(userId))
      },
      async resetData() {
        // 다음 시작 때 워커가 새로 만든다. 열린 다른 탭도 새로고침해야 한다
        bumpGeneration()
        safeSession()?.removeItem(USER_KEY)
        window.location.reload()
      },
      setSimulatedOffline(o: boolean) {
        offline = o
        if (o) safeSession()?.setItem(OFFLINE_KEY, '1')
        else safeSession()?.removeItem(OFFLINE_KEY)
        offlineListeners.forEach((cb) => cb(o))
        window.dispatchEvent(new Event(o ? 'madb-offline' : 'madb-online'))
      },
      isSimulatedOffline: () => offline,
    },
  }
  if (import.meta.env.DEV) (window as unknown as { __madb?: Backend }).__madb = backend
  return backend
}
