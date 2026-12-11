/** Edge Function admin-login 요청 처리 (D-037) */
import {
  clientKey,
  handleAdminLogin,
  type AdminLoginDeps,
  type VerifyStatus,
} from '../../supabase/functions/admin-login/handler'

function deps(status: VerifyStatus, overrides: Partial<AdminLoginDeps> = {}) {
  const calls = { verify: [] as [string, string][], issued: 0, logs: [] as string[] }
  const d: AdminLoginDeps = {
    async verify(password, client) {
      calls.verify.push([password, client])
      return status
    },
    async issueAdminSession() {
      calls.issued++
      return { tokenHash: 'hash-1' }
    },
    logError: (m) => calls.logs.push(m),
    ...overrides,
  }
  return { d, calls }
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://x/functions/v1/admin-login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

describe('admin-login 처리', () => {
  it('맞으면 관리자 세션 토큰을 준다', async () => {
    const { d, calls } = deps('ok')
    const res = await handleAdminLogin(
      post({ password: '0005' }, { 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }),
      d,
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok', token_hash: 'hash-1' })
    expect(calls.verify).toEqual([['0005', '1.2.3.4']])
    expect(calls.issued).toBe(1)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })

  it.each(['wrong', 'locked', 'not_set'] as const)('%s면 토큰 없이 결과만 준다', async (status) => {
    const { d, calls } = deps(status)
    const res = await handleAdminLogin(post({ password: '9999' }), d)
    expect(await res.json()).toEqual({ status })
    expect(calls.issued).toBe(0)
  })

  it('비밀번호가 없거나 문자열이 아니거나 너무 길면 확인하지 않고 거부', async () => {
    for (const body of [
      {},
      { password: '' },
      { password: 1234 },
      { password: 'x'.repeat(201) },
      'not json',
    ]) {
      const { d, calls } = deps('ok')
      const res = await handleAdminLogin(post(body), d)
      expect(res.status).toBe(400)
      expect(calls.verify).toHaveLength(0)
    }
  })

  it('POST 외 메서드는 거부, OPTIONS는 CORS 응답', async () => {
    const { d } = deps('ok')
    expect((await handleAdminLogin(new Request('https://x', { method: 'GET' }), d)).status).toBe(405)
    const pre = await handleAdminLogin(new Request('https://x', { method: 'OPTIONS' }), d)
    expect(pre.status).toBe(200)
    expect(pre.headers.get('Access-Control-Allow-Headers')).toContain('authorization')
  })

  it('서버 오류는 500이고 비밀번호를 응답·로그에 남기지 않는다', async () => {
    const { d, calls } = deps('ok', {
      issueAdminSession: async () => {
        throw new Error('generateLink: boom')
      },
    })
    const res = await handleAdminLogin(post({ password: 'secret-pw' }), d)
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(text).not.toContain('secret-pw')
    expect(calls.logs.join(' ')).not.toContain('secret-pw')
    expect(calls.logs.join(' ')).toContain('boom')
  })

  it('접속처: 프록시 헤더가 없으면 다른 헤더나 unknown', () => {
    expect(clientKey(new Request('https://x', { headers: { 'cf-connecting-ip': '5.6.7.8' } }))).toBe(
      '5.6.7.8',
    )
    expect(clientKey(new Request('https://x'))).toBe('unknown')
  })
})
