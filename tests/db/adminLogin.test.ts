/** 관리자 비밀번호 로그인 (D-037): 서버 전용 확인·시도 제한·권한 허용/거부 */
import { LOCAL_PASSWORD_ADMIN_ID, localAdminPasswordLogin } from '@/infrastructure/local/adminLogin'
import { as, createDb, createUser, type Db } from './harness'

let db: Db
let admin: string
let player: string

/** Edge Function이 service_role 키로 부르는 것과 같은 권한 */
function asService<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role service_role')
    return (await tx.query<T>(sql, params)).rows
  })
}
const verify = async (pw: string, client = 'ip-a') =>
  (await asService<{ r: string }>(`select public.admin_password_verify($1, $2) as r`, [pw, client]))[0]!.r

beforeAll(async () => {
  db = await createDb()
})
beforeEach(async () => {
  await db.exec(`delete from public.admin_login_secret; delete from public.admin_login_attempts;`)
  admin = await createUser(db, { admin: true })
  player = await createUser(db)
})

describe('비밀번호 설정', () => {
  it('설정 전에는 not_set', async () => {
    expect(await verify('0005')).toBe('not_set')
  })

  it('관리자는 설정할 수 있고, 맞는 비밀번호만 ok', async () => {
    await as(db, admin).rpc('admin_set_login_password', { p_password: '0005' })
    expect(await verify('0005')).toBe('ok')
    expect(await verify('0006')).toBe('wrong')
    const st = await as(db, admin).rpc<{ is_set: boolean }>('admin_login_password_status')
    expect(st.is_set).toBe(true)
  })

  it('해시만 저장하고 평문은 남기지 않는다', async () => {
    await as(db, admin).rpc('admin_set_login_password', { p_password: '0005' })
    const rows = await db.query<Record<string, string>>(`select * from public.admin_login_secret`)
    expect(JSON.stringify(rows.rows)).not.toContain('0005')
  })

  it('관리자가 아니면 설정·상태 조회가 거부된다', async () => {
    await expect(as(db, player).rpc('admin_set_login_password', { p_password: '1234' })).rejects.toThrow()
    await expect(as(db, null).rpc('admin_set_login_password', { p_password: '1234' })).rejects.toThrow()
    await expect(as(db, player).rpc('admin_login_password_status')).rejects.toThrow()
  })

  it('4자 미만은 거부된다', async () => {
    await expect(as(db, admin).rpc('admin_set_login_password', { p_password: '123' })).rejects.toThrow(
      /4자 이상/,
    )
  })
})

describe('서버 전용 함수', () => {
  it('로그인한 사용자·방문자는 확인·권한 부여 함수를 직접 부를 수 없다', async () => {
    await as(db, admin).rpc('admin_set_login_password', { p_password: '0005' })
    for (const who of [null, player, admin]) {
      await expect(as(db, who).rpc('admin_password_verify', { p_password: '0005' })).rejects.toThrow()
      await expect(as(db, who).rpc('admin_password_grant', { p_user_id: player })).rejects.toThrow()
    }
  })

  it('해시 표와 시도 기록은 아무도 직접 읽을 수 없다', async () => {
    await as(db, admin).rpc('admin_set_login_password', { p_password: '0005' })
    for (const who of [null, player, admin]) {
      await expect(as(db, who).query(`select * from public.admin_login_secret`)).rejects.toThrow()
      await expect(as(db, who).query(`select * from public.admin_login_attempts`)).rejects.toThrow()
    }
  })

  it('권한 부여는 대상 계정을 관리자로 만든다', async () => {
    await asService(`select public.admin_password_grant($1)`, [player])
    const p = await db.query<{ is_admin: boolean }>(`select is_admin from public.profiles where id = $1`, [
      player,
    ])
    expect(p.rows[0]!.is_admin).toBe(true)
  })
})

describe('시도 횟수 제한', () => {
  it('같은 접속처에서 5번 틀리면 맞는 비밀번호도 잠금', async () => {
    await as(db, admin).rpc('admin_set_login_password', { p_password: '0005' })
    for (let i = 0; i < 5; i++) expect(await verify('9999')).toBe('wrong')
    expect(await verify('0005')).toBe('locked')
    // 다른 접속처는 아직 가능
    expect(await verify('0005', 'ip-b')).toBe('ok')
  })

  it('전체 20번 실패면 모든 접속처 잠금', async () => {
    await as(db, admin).rpc('admin_set_login_password', { p_password: '0005' })
    for (let i = 0; i < 20; i++) await verify('9999', `ip-${i % 4}`)
    expect(await verify('0005', 'ip-new')).toBe('locked')
  })

  it('15분이 지나면 다시 시도할 수 있고, 비밀번호를 바꾸면 잠금이 풀린다', async () => {
    await as(db, admin).rpc('admin_set_login_password', { p_password: '0005' })
    for (let i = 0; i < 5; i++) await verify('9999')
    await db.query(`update public.admin_login_attempts set attempted_at = now() - interval '16 minutes'`)
    expect(await verify('0005')).toBe('ok')
    for (let i = 0; i < 5; i++) await verify('9999')
    expect(await verify('0005')).toBe('locked')
    await as(db, admin).rpc('admin_set_login_password', { p_password: '0005' })
    expect(await verify('0005')).toBe('ok')
  })
})

describe('로컬 모드 로그인 (Edge Function과 같은 순서)', () => {
  it('맞으면 전용 관리자 계정을 만들어 관리자 권한을 주고, 다시 로그인해도 같은 계정', async () => {
    await as(db, admin).rpc('admin_set_login_password', { p_password: '0005' })
    const first = await localAdminPasswordLogin(db, '0005')
    expect(first).toEqual({ status: 'ok', userId: LOCAL_PASSWORD_ADMIN_ID })
    const p = await db.query<{ is_admin: boolean; display_name: string }>(
      `select is_admin, display_name from public.profiles where id = $1`,
      [LOCAL_PASSWORD_ADMIN_ID],
    )
    expect(p.rows[0]).toEqual({ is_admin: true, display_name: '관리자(비밀번호)' })
    // 그 계정으로 관리자 전용 함수 사용 가능
    expect(
      await as(db, LOCAL_PASSWORD_ADMIN_ID).rpc<{ is_set: boolean }>('admin_login_password_status'),
    ).toMatchObject({
      is_set: true,
    })
    // 관리자 해제 후 다시 로그인하면 다시 관리자
    await db.query(`update public.profiles set is_admin = false where id = $1`, [LOCAL_PASSWORD_ADMIN_ID])
    expect((await localAdminPasswordLogin(db, '0005')).userId).toBe(LOCAL_PASSWORD_ADMIN_ID)
    const again = await db.query<{ is_admin: boolean }>(
      `select is_admin from public.profiles where id = $1`,
      [LOCAL_PASSWORD_ADMIN_ID],
    )
    expect(again.rows[0]!.is_admin).toBe(true)
  })

  it('틀리면 계정을 만들지 않고 실패를 기록한다', async () => {
    await db.query(`delete from auth.users where id = $1`, [LOCAL_PASSWORD_ADMIN_ID])
    await as(db, admin).rpc('admin_set_login_password', { p_password: '0005' })
    expect(await localAdminPasswordLogin(db, '1111')).toEqual({ status: 'wrong', userId: null })
    const u = await db.query(`select 1 from auth.users where id = $1`, [LOCAL_PASSWORD_ADMIN_ID])
    expect(u.rows).toHaveLength(0)
    const a = await db.query<{ ok: boolean }>(`select ok from public.admin_login_attempts`)
    expect(a.rows).toEqual([{ ok: false }])
  })
})
