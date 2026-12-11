/**
 * 로컬 모드의 관리자 비밀번호 로그인 (운영 Edge Function `admin-login`과 같은 순서).
 * 확인·권한 부여는 실제 마이그레이션의 함수를 service_role로 호출한다.
 */
import type { AdminPasswordStatus } from '@/application/adminLogin'
import type { TransactionalDb } from './pgliteDb'

/** 로컬 모드 전용 관리자 계정 (운영의 ADMIN_LOGIN_EMAIL 계정에 해당) */
export const LOCAL_PASSWORD_ADMIN_ID = '00000000-0000-4000-8000-0000000000ad'

export async function localAdminPasswordLogin(
  db: TransactionalDb,
  password: string,
  client = 'local',
): Promise<{ status: AdminPasswordStatus; userId: string | null }> {
  // 실패 기록이 남아야 하므로 확인만 따로 커밋한다
  const status = await db.transaction(async (tx) => {
    await tx.exec('set local role service_role')
    const r = await tx.query<{ r: AdminPasswordStatus }>(`select public.admin_password_verify($1, $2) as r`, [
      password,
      client,
    ])
    return r.rows[0]!.r
  })
  if (status !== 'ok') return { status, userId: null }

  await db.transaction(async (tx) => {
    // Supabase Auth가 하는 계정 생성(트리거로 프로필 생성)
    await tx.query(
      `insert into auth.users (id, email, raw_user_meta_data) values ($1, 'password-admin@local', $2)
       on conflict (id) do nothing`,
      [LOCAL_PASSWORD_ADMIN_ID, JSON.stringify({ name: '관리자(비밀번호)' })],
    )
    await tx.exec('set local role service_role')
    await tx.query(`select public.admin_password_grant($1)`, [LOCAL_PASSWORD_ADMIN_ID])
  })
  return { status, userId: LOCAL_PASSWORD_ADMIN_ID }
}
