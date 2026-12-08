import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBackend } from './BackendContext'
import type { Profile } from '@/application/types'

interface AuthState {
  userId: string | null
  profile: Profile | null
  loading: boolean
  isAdmin: boolean
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const backend = useBackend()
  const queryClient = useQueryClient()
  const [userId, setUserId] = useState<string | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const loadProfile = useCallback(
    async (uid: string | null) => {
      if (!uid) {
        setProfile(null)
        return
      }
      try {
        const rows = await backend.select<Profile>('profiles', {
          filters: [{ col: 'id', op: 'eq', value: uid }],
        })
        setProfile(rows[0] ?? null)
      } catch {
        setProfile(null)
      }
    },
    [backend],
  )

  useEffect(() => {
    let alive = true
    void (async () => {
      const uid = await backend.getUserId()
      if (!alive) return
      setUserId(uid)
      await loadProfile(uid)
      if (alive) setLoading(false)
    })()
    const off = backend.onAuthChange(async (uid) => {
      setUserId(uid)
      await loadProfile(uid)
      setLoading(false)
      void queryClient.invalidateQueries()
    })
    return () => {
      alive = false
      off()
    }
  }, [backend, loadProfile, queryClient])

  const value = useMemo<AuthState>(
    () => ({
      userId,
      profile,
      loading,
      isAdmin: !!profile?.is_admin,
      refresh: () => loadProfile(userId),
      signOut: async () => {
        await backend.signOut()
        setUserId(null)
        setProfile(null)
        void queryClient.invalidateQueries()
      },
    }),
    [userId, profile, loading, loadProfile, backend, queryClient],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const a = useContext(AuthContext)
  if (!a) throw new Error('AuthProvider 밖에서 useAuth를 호출했습니다')
  return a
}
