/**
 * 환경 변수 검증. 비밀값(service role key 등)은 절대 VITE_ 변수로 두지 않는다.
 * - VITE_DATA_MODE=local    : 브라우저 안 PGlite + 예시 데이터 + 개발용 로그인 (외부 계정 불필요)
 * - VITE_DATA_MODE=supabase : 실제 Supabase(Auth·RLS·Realtime) + 카카오 로그인
 */
export type DataMode = 'local' | 'supabase'

export interface AppEnv {
  mode: DataMode
  supabaseUrl: string | null
  supabaseAnonKey: string | null
  appName: string
}

export class EnvError extends Error {}

export function parseEnv(raw: Record<string, string | boolean | undefined>): AppEnv {
  const str = (k: string) => {
    const v = raw[k]
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
  }
  const explicit = str('VITE_DATA_MODE')
  const supabaseUrl = str('VITE_SUPABASE_URL')
  const supabaseAnonKey = str('VITE_SUPABASE_ANON_KEY')
  if (explicit && explicit !== 'local' && explicit !== 'supabase') {
    throw new EnvError(`VITE_DATA_MODE는 local 또는 supabase여야 합니다 (현재: ${explicit})`)
  }
  const mode: DataMode =
    (explicit as DataMode | null) ?? (supabaseUrl && supabaseAnonKey ? 'supabase' : 'local')
  if (mode === 'supabase') {
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new EnvError('supabase 모드에는 VITE_SUPABASE_URL과 VITE_SUPABASE_ANON_KEY가 필요합니다')
    }
    if (!/^https?:\/\//.test(supabaseUrl)) throw new EnvError('VITE_SUPABASE_URL 형식이 올바르지 않습니다')
    if (/service_role/i.test(supabaseAnonKey) || looksLikeServiceRole(supabaseAnonKey)) {
      throw new EnvError('브라우저에는 anon/publishable 키만 넣어야 합니다. service role 키를 쓰지 마세요')
    }
  }
  return { mode, supabaseUrl, supabaseAnonKey, appName: str('VITE_APP_NAME') ?? 'Mad.B 리그' }
}

/** JWT 형식의 키라면 role 클레임이 service_role인지 확인한다 */
function looksLikeServiceRole(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  const parts = key.split('.')
  if (parts.length !== 3) return false
  try {
    const payload = JSON.parse(atob(parts[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string }
    return payload.role === 'service_role'
  } catch {
    return false
  }
}

let cached: AppEnv | null = null
export function getEnv(): AppEnv {
  cached ??= parseEnv(import.meta.env as unknown as Record<string, string>)
  return cached
}
