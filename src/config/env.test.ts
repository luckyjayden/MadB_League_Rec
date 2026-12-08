import { parseEnv } from './env'

const jwt = (role: string) => `x.${btoa(JSON.stringify({ role }))}.y`

describe('환경 변수 검증', () => {
  it('값이 없으면 local 모드', () => {
    expect(parseEnv({}).mode).toBe('local')
  })
  it('Supabase 값이 있으면 supabase 모드', () => {
    expect(
      parseEnv({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: jwt('anon') }).mode,
    ).toBe('supabase')
  })
  it('supabase 모드에 값이 빠지면 오류', () => {
    expect(() => parseEnv({ VITE_DATA_MODE: 'supabase' })).toThrow(/VITE_SUPABASE_URL/)
  })
  it('service role 키는 거부', () => {
    expect(() =>
      parseEnv({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: jwt('service_role') }),
    ).toThrow(/service role/)
    expect(() =>
      parseEnv({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'sb_secret_abc' }),
    ).toThrow()
  })
  it('잘못된 모드 값은 거부', () => {
    expect(() => parseEnv({ VITE_DATA_MODE: 'prod' })).toThrow()
  })
})
