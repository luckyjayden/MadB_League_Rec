/** 관리자 비밀번호 로그인 (D-037) — 운영(Edge Function)과 로컬 모드가 같은 결과값·문구를 쓴다 */
import { BackendError } from '@/infrastructure/errors'

/** DB 함수 admin_password_verify의 결과 */
export type AdminPasswordStatus = 'ok' | 'wrong' | 'locked' | 'not_set'

/** DB 함수(admin_set_login_password)와 같은 최소 길이 */
export const ADMIN_PASSWORD_MIN_LENGTH = 4
/** 서버가 받는 최대 길이(Edge Function과 같음) */
export const ADMIN_PASSWORD_MAX_LENGTH = 200

/** 실패 결과를 화면에 보여 줄 오류로 바꾼다 */
export function adminLoginFailure(status: Exclude<AdminPasswordStatus, 'ok'> | 'invalid'): BackendError {
  switch (status) {
    case 'wrong':
      return new BackendError('ADMIN_LOGIN_WRONG', '비밀번호가 맞지 않습니다.')
    case 'locked':
      return new BackendError(
        'ADMIN_LOGIN_LOCKED',
        '틀린 시도가 많아 잠시 잠겼습니다. 15분 뒤에 다시 시도하세요.',
      )
    case 'not_set':
      return new BackendError(
        'ADMIN_LOGIN_NOT_SET',
        '관리자 비밀번호가 아직 설정되지 않았습니다. 카카오로 로그인한 관리자가 먼저 설정해야 합니다.',
      )
    case 'invalid':
      return new BackendError('ADMIN_LOGIN_INVALID', '비밀번호를 입력하세요.')
  }
}
