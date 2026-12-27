import { createContext, useContext, useEffect } from 'react'

/**
 * 화면이 상단 바 모양을 바꿀 때 쓴다 (디자인 프로토타입).
 * - back: 모바일에서 로고 대신 뒤로 가기 + 화면 제목 (경기 룸·제출서). PC는 기본 상단 바 그대로
 * - admin: 리그 이름 배지 대신 "관리자" 배지 + 화면 제목 (리그 생성)
 */
export type PageHeader =
  | { kind: 'back'; title: string; sub?: string; backTo: string; backLabel: string }
  | { kind: 'admin'; title: string }

export const PageHeaderContext = createContext<(h: PageHeader | null) => void>(() => {})

export function usePageHeader(header: PageHeader | null) {
  const set = useContext(PageHeaderContext)
  const kind = header?.kind
  const title = header?.title
  const sub = header?.kind === 'back' ? header.sub : undefined
  const backTo = header?.kind === 'back' ? header.backTo : undefined
  const backLabel = header?.kind === 'back' ? header.backLabel : undefined
  useEffect(() => {
    if (!kind || !title) return
    set(
      kind === 'back'
        ? { kind, title, sub, backTo: backTo ?? '/', backLabel: backLabel ?? '뒤로' }
        : { kind, title },
    )
    return () => set(null)
  }, [set, kind, title, sub, backTo, backLabel])
}
