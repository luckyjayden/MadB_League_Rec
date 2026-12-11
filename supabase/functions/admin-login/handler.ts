/**
 * 관리자 비밀번호 로그인 요청 처리 (D-037). Deno·Supabase에 의존하지 않는 순수 로직이라
 * Vitest로 시험한다(tests/functions/adminLoginHandler.test.ts). 실제 연결은 index.ts.
 *
 * 응답: 확인 결과는 모두 200 + { status }. 성공이면 1회용 로그인 토큰(token_hash)을 함께 준다.
 * 비밀번호·토큰은 로그에 남기지 않는다.
 */

export type VerifyStatus = 'ok' | 'wrong' | 'locked' | 'not_set'

export interface AdminLoginDeps {
  /** service_role로 admin_password_verify 호출 (실패 기록·잠금 포함) */
  verify(password: string, client: string): Promise<VerifyStatus>
  /** 전용 관리자 계정을 만들거나 찾아 관리자 권한을 주고, 그 계정의 1회용 로그인 토큰을 만든다 */
  issueAdminSession(): Promise<{ tokenHash: string }>
  /** 오류 기록 (기본 console.error) */
  logError?(message: string): void
}

export const MAX_PASSWORD_LENGTH = 200

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

/** 시도 횟수 제한에 쓰는 접속처. 프록시가 붙인 첫 번째 주소를 쓴다 */
export function clientKey(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const ip = forwarded || req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || 'unknown'
  return ip.slice(0, 100)
}

export async function handleAdminLogin(req: Request, deps: AdminLoginDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ status: 'error', message: 'POST만 허용합니다' }, 405)

  let password: unknown
  try {
    password = ((await req.json()) as { password?: unknown } | null)?.password
  } catch {
    return json({ status: 'invalid' }, 400)
  }
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    return json({ status: 'invalid' }, 400)
  }

  const log = deps.logError ?? ((m: string) => console.error(m))
  try {
    const status = await deps.verify(password, clientKey(req))
    if (status !== 'ok') return json({ status })
    const { tokenHash } = await deps.issueAdminSession()
    return json({ status: 'ok', token_hash: tokenHash })
  } catch (e) {
    log(`admin-login 실패: ${e instanceof Error ? e.message : String(e)}`)
    return json({ status: 'error', message: '서버 오류로 로그인하지 못했습니다' }, 500)
  }
}
