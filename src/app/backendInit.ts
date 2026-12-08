import { getEnv } from '@/config/env'
import type { Backend } from '@/infrastructure/backend'
import { createSupabaseBackend } from '@/infrastructure/supabase/supabaseBackend'

let pending: Promise<Backend> | null = null

/** 앱 전체에서 한 번만 만든다 (StrictMode 이중 실행에도 워커·연결이 하나) */
export function initBackend(): Promise<Backend> {
  pending ??= createBackend()
  return pending
}

async function createBackend(): Promise<Backend> {
  const env = getEnv()
  if (env.mode === 'supabase') return createSupabaseBackend(env)
  if (!__ALLOW_LOCAL_MODE__) {
    throw new Error('이 빌드는 운영용입니다. VITE_SUPABASE_URL과 VITE_SUPABASE_ANON_KEY를 설정하세요')
  }
  const { createLocalBackend } = await import('@/infrastructure/local/localBackend')
  return createLocalBackend()
}
