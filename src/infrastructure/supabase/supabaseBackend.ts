import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { AppEnv } from '@/config/env'
import {
  assertIdent,
  type Backend,
  type GameChannelHandlers,
  type PresenceMeta,
  type SelectOptions,
} from '../backend'
import { BackendError, NetworkError, toBackendError } from '../errors'
import {
  ADMIN_PASSWORD_MAX_LENGTH,
  adminLoginFailure,
  type AdminPasswordStatus,
} from '@/application/adminLogin'
import type { ServerStatEvent } from '@/application/types'

/**
 * 운영 구현: Supabase Postgres(RLS) + Auth(카카오) + Realtime.
 * 브라우저에는 anon/publishable 키만 쓴다. 모든 권한은 DB의 RLS와 RPC가 검증한다.
 */
export function createSupabaseBackend(env: AppEnv): Backend {
  const client: SupabaseClient = createClient(env.supabaseUrl!, env.supabaseAnonKey!, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    realtime: { params: { eventsPerSecond: 20 } },
  })

  return {
    mode: 'supabase',

    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      try {
        const { data, error } = await client.rpc(assertIdent(fn), args)
        if (error) throw toBackendError(error)
        return data as T
      } catch (e) {
        throw toBackendError(e)
      }
    },

    async select<T>(table: string, opts: SelectOptions = {}) {
      try {
        let q = client.from(assertIdent(table)).select(opts.columns ?? '*')
        for (const f of opts.filters ?? []) {
          assertIdent(f.col)
          if (f.op === 'in') q = q.in(f.col, f.value as unknown[])
          else if (f.op === 'is') q = q.is(f.col, f.value as null)
          else q = q.filter(f.col, f.op, f.value as string)
        }
        for (const o of opts.order ?? []) q = q.order(assertIdent(o.col), { ascending: o.ascending ?? true })
        if (opts.limit) q = q.limit(opts.limit)
        const { data, error } = await q
        if (error) throw toBackendError(error)
        return (data ?? []) as T[]
      } catch (e) {
        throw toBackendError(e)
      }
    },

    async getUserId() {
      const { data } = await client.auth.getSession()
      return data.session?.user.id ?? null
    },

    onAuthChange(cb) {
      const { data } = client.auth.onAuthStateChange((_event, session) => cb(session?.user.id ?? null))
      return () => data.subscription.unsubscribe()
    },

    async signInWithKakao() {
      // Supabase가 이메일·프로필 사진·닉네임을 항상 요청한다(D-040). 이메일은 선택 동의이며 앱에서 쓰지 않는다.
      const { error } = await client.auth.signInWithOAuth({
        provider: 'kakao',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          scopes: 'profile_nickname',
        },
      })
      if (error) throw toBackendError(error)
    },

    async signInWithAdminPassword(password: string) {
      if (!password || password.length > ADMIN_PASSWORD_MAX_LENGTH) throw adminLoginFailure('invalid')
      // Edge Function(supabase/functions/admin-login)이 비밀번호를 확인하고 1회용 로그인 토큰을 준다
      const { data, error } = await client.functions.invoke<{
        status: AdminPasswordStatus | 'invalid' | 'error'
        token_hash?: string
      }>('admin-login', { body: { password } })
      if (error) {
        if (error.name === 'FunctionsFetchError') throw new NetworkError()
        throw new BackendError(
          'ADMIN_LOGIN_SERVER',
          '관리자 로그인 서버 오류입니다. 잠시 뒤 다시 시도하세요.',
        )
      }
      const status = data?.status
      if (status === 'wrong' || status === 'locked' || status === 'not_set' || status === 'invalid')
        throw adminLoginFailure(status)
      if (status !== 'ok' || !data?.token_hash)
        throw new BackendError(
          'ADMIN_LOGIN_SERVER',
          '관리자 로그인 서버 오류입니다. 잠시 뒤 다시 시도하세요.',
        )
      // 세션이 생기면 onAuthStateChange가 화면에 알린다
      const verified = await client.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' })
      if (verified.error) throw toBackendError(verified.error)
    },

    async signOut() {
      await client.auth.signOut()
    },

    subscribeGame(gameId: string, handlers: GameChannelHandlers, presence?: PresenceMeta) {
      handlers.onStatus?.('connecting')
      const channel = client.channel(`game:${gameId}`, {
        config: { presence: { key: presence?.userId ?? `viewer-${crypto.randomUUID()}` } },
      })
      channel
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'stat_events', filter: `game_id=eq.${gameId}` },
          (payload) => handlers.onEvents?.([payload.new as ServerStatEvent]),
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'game_sides', filter: `game_id=eq.${gameId}` },
          () => handlers.onGameChange?.(),
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
          () => handlers.onGameChange?.(),
        )
        .on('presence', { event: 'sync' }, () => {
          const state = channel.presenceState<PresenceMeta>()
          handlers.onPresence?.(Object.values(state).flat())
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            handlers.onStatus?.('connected')
            if (presence) await channel.track(presence)
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            handlers.onStatus?.('disconnected')
          }
        })
      return () => {
        void client.removeChannel(channel)
      }
    },

    onDataChange(cb) {
      const handler = () => {
        if (document.visibilityState === 'visible') cb()
      }
      document.addEventListener('visibilitychange', handler)
      return () => document.removeEventListener('visibilitychange', handler)
    },
  }
}
