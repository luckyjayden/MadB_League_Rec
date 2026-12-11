/**
 * Supabase Edge Function: 관리자 비밀번호 로그인 (D-037)
 *
 * 1. 비밀번호를 DB 함수 admin_password_verify로 확인(service_role 전용, 시도 횟수 제한)
 * 2. 맞으면 전용 관리자 계정(ADMIN_LOGIN_EMAIL)을 만들거나 찾아 admin_password_grant로 관리자 권한 부여
 * 3. 그 계정의 1회용 로그인 토큰(magic link token hash)을 돌려준다 → 브라우저가 verifyOtp로 세션 생성
 *
 * 메일은 보내지 않는다(generateLink는 링크만 만든다). service role key는 이 함수 안에서만 쓴다.
 * 배포: npx supabase functions deploy admin-login --no-verify-jwt  (docs/DEPLOYMENT.md)
 */
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleAdminLogin, type VerifyStatus } from './handler.ts'

const ADMIN_DISPLAY_NAME = '관리자(비밀번호)'
const email = Deno.env.get('ADMIN_LOGIN_EMAIL') ?? 'password-admin@madb-league.invalid'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

Deno.serve((req) =>
  handleAdminLogin(req, {
    async verify(password, client) {
      const { data, error } = await admin.rpc('admin_password_verify', {
        p_password: password,
        p_client: client,
      })
      if (error) throw new Error(`verify: ${error.message}`)
      return data as VerifyStatus
    },

    async issueAdminSession() {
      const created = await admin.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: { name: ADMIN_DISPLAY_NAME },
      })
      // 이미 있으면 그대로 쓴다
      if (created.error && created.error.code !== 'email_exists' && !/already/i.test(created.error.message)) {
        throw new Error(`createUser: ${created.error.message}`)
      }
      const link = await admin.auth.admin.generateLink({ type: 'magiclink', email })
      if (link.error) throw new Error(`generateLink: ${link.error.message}`)
      const grant = await admin.rpc('admin_password_grant', { p_user_id: link.data.user.id })
      if (grant.error) throw new Error(`grant: ${grant.error.message}`)
      return { tokenHash: link.data.properties.hashed_token }
    },
  }),
)
