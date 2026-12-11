import type { PGlite } from '@electric-sql/pglite'
import type { Backend, GameChannelHandlers } from '@/infrastructure/backend'
import { NetworkError, toBackendError } from '@/infrastructure/errors'
import { callRpc, withActor } from '@/infrastructure/local/pgliteDb'

/** 실제 PGlite DB 위의 테스트용 Backend. 네트워크 끊김·응답 유실을 흉내 낸다. */
export function createTestBackend(db: PGlite, userId: string | null) {
  const channels = new Set<GameChannelHandlers>()
  const ctl = {
    offline: false,
    /** true면 서버는 반영하지만 응답이 유실된다 (다음 1회) */
    loseNextResponse: false,
    rpcCalls: [] as string[],
  }
  const backend: Backend = {
    mode: 'local',
    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      ctl.rpcCalls.push(fn)
      if (ctl.offline) throw new NetworkError()
      try {
        const r = await withActor(db, { userId }, (tx) => callRpc<T>(tx, fn, args))
        if (ctl.loseNextResponse) {
          ctl.loseNextResponse = false
          throw new NetworkError()
        }
        return r
      } catch (e) {
        throw toBackendError(e)
      }
    },
    async select() {
      return []
    },
    async getUserId() {
      return userId
    },
    onAuthChange: () => () => {},
    async signInWithKakao() {},
    async signInWithAdminPassword() {},
    async signOut() {},
    subscribeGame(_gameId, handlers) {
      channels.add(handlers)
      handlers.onStatus?.('connected')
      return () => channels.delete(handlers)
    },
    onDataChange: () => () => {},
  }
  return { backend, ctl, channels }
}
