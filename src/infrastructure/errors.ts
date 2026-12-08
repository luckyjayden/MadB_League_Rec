/** 서버 오류 정규화. DB 함수는 "CODE: 사용자 메시지" 형식으로 예외를 던진다. */
export class BackendError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'BackendError'
  }
}

/** 네트워크 단절·타임아웃 등 재시도하면 성공할 수 있는 오류 */
export class NetworkError extends Error {
  constructor(message = '네트워크에 연결할 수 없습니다') {
    super(message)
    this.name = 'NetworkError'
  }
}

const CODE_RE = /^([A-Z_]{3,}):\s*(.+)$/s

export function toBackendError(raw: unknown): BackendError | NetworkError {
  if (raw instanceof BackendError || raw instanceof NetworkError) return raw
  const message =
    raw instanceof Error
      ? raw.message
      : typeof raw === 'object' && raw && 'message' in raw
        ? String((raw as { message: unknown }).message)
        : String(raw)
  if (/Failed to fetch|NetworkError|Load failed|network|fetch failed|ECONNREFUSED|timeout/i.test(message)) {
    return new NetworkError()
  }
  const m = message.match(CODE_RE)
  if (m) return new BackendError(m[1]!, m[2]!.trim())
  if (/permission denied|row-level security/i.test(message))
    return new BackendError('FORBIDDEN', '권한이 없습니다')
  return new BackendError('UNKNOWN', message || '알 수 없는 오류가 발생했습니다')
}

/** 화면에 보여 줄 한국어 메시지 */
export function errorMessage(e: unknown): string {
  const err = toBackendError(e)
  return err.message
}

export function isNetworkError(e: unknown): boolean {
  return toBackendError(e) instanceof NetworkError
}
