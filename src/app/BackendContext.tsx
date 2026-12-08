import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Backend } from '@/infrastructure/backend'
import { initBackend } from './backendInit'
import { FullScreenMessage } from '@/components/ui'

const BackendContext = createContext<Backend | null>(null)

export function BackendProvider({ children, backend: injected }: { children: ReactNode; backend?: Backend }) {
  const [backend, setBackend] = useState<Backend | null>(injected ?? null)
  const [error, setError] = useState<string | null>(null)
  const queryClient = useQueryClient()

  useEffect(() => {
    if (injected) return
    let alive = true
    initBackend()
      .then((b) => alive && setBackend(b))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
  }, [injected])

  useEffect(() => {
    if (!backend) return
    return backend.onDataChange(() => void queryClient.invalidateQueries())
  }, [backend, queryClient])

  if (error) return <FullScreenMessage title="앱을 시작할 수 없습니다" body={error} />
  if (!backend)
    return <FullScreenMessage title="불러오는 중" body="리그 데이터를 준비하고 있습니다…" loading />
  return <BackendContext.Provider value={backend}>{children}</BackendContext.Provider>
}

export function useBackend(): Backend {
  const b = useContext(BackendContext)
  if (!b) throw new Error('BackendProvider 밖에서 useBackend를 호출했습니다')
  return b
}
