import type { DataMode } from '@/config/env'
import type { ServerStatEvent } from '@/application/types'

export type FilterOp = 'eq' | 'neq' | 'in' | 'gte' | 'lte' | 'gt' | 'lt' | 'is'
export interface Filter {
  col: string
  op: FilterOp
  value: unknown
}
export interface SelectOptions {
  columns?: string
  filters?: Filter[]
  order?: { col: string; ascending?: boolean }[]
  limit?: number
}

export type ChannelStatus = 'connecting' | 'connected' | 'disconnected'

export interface PresenceMeta {
  userId: string
  role: 'recorder' | 'viewer'
  side: 'black' | 'white' | null
}

export interface GameChannelHandlers {
  /** 서버가 반영한(권한 검증된) 기록 이벤트 */
  onEvents?: (events: ServerStatEvent[]) => void
  /** 경기 상태·편 점유·쿼터 등 변경 → 스냅샷 다시 받기 */
  onGameChange?: () => void
  onStatus?: (status: ChannelStatus) => void
  onPresence?: (members: PresenceMeta[]) => void
}

export interface DevUser {
  id: string
  name: string
  isAdmin: boolean
  playerName: string | null
}

/** 데이터·인증·실시간 경계. 운영(Supabase)과 로컬(PGlite)이 같은 인터페이스를 구현한다. */
export interface Backend {
  readonly mode: DataMode
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>
  select<T = Record<string, unknown>>(table: string, opts?: SelectOptions): Promise<T[]>

  getUserId(): Promise<string | null>
  onAuthChange(cb: (userId: string | null) => void): () => void
  signInWithKakao(): Promise<void>
  /** 관리자 비밀번호 로그인 (D-037). 실패하면 BackendError(ADMIN_LOGIN_*)를 던진다 */
  signInWithAdminPassword(password: string): Promise<void>
  signOut(): Promise<void>

  subscribeGame(gameId: string, handlers: GameChannelHandlers, presence?: PresenceMeta): () => void
  /** 다른 탭·기기에서 데이터가 바뀌었을 때 (로컬 모드). 운영에서는 화면 포커스 시 다시 받는다 */
  onDataChange(cb: () => void): () => void

  /** 로컬 모드 전용 */
  dev?: {
    users(): Promise<DevUser[]>
    signIn(userId: string): Promise<void>
    resetData(): Promise<void>
    setSimulatedOffline(offline: boolean): void
    isSimulatedOffline(): boolean
  }
}

const IDENT = /^[a-z_][a-z0-9_]*$/
export function assertIdent(name: string): string {
  if (!IDENT.test(name)) throw new Error(`잘못된 식별자: ${name}`)
  return name
}
