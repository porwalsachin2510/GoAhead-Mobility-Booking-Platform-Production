import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { api } from '../lib/api'
import { Toast } from '../components/ui'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const { data, error, isLoading, mutate } = useSWR('/auth/me', (p) => api(p), { shouldRetryOnError: false, revalidateOnFocus: false })
  const { mutate: globalMutate } = useSWRConfig()
  const [toast, setToast] = useState(null)

  const login = useCallback(
    async (payload) => {
      const session = await api('/auth/login', { method: 'POST', body: payload })
      await mutate(session, { revalidate: false })
      return session
    },
    [mutate],
  )

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {})
    await globalMutate(() => true, undefined, { revalidate: false })
    await mutate(undefined, { revalidate: false })
  }, [mutate, globalMutate])

  const notify = useCallback((t) => setToast(t), [])
  const closeToast = useCallback(() => setToast(null), [])

  const value = useMemo(
    () => ({
      user: error ? null : data?.user || null,
      organization: error ? null : data?.organization || null,
      loading: isLoading,
      login,
      logout,
      refresh: mutate,
      notify,
      isAdmin: ['company_owner', 'corporate_admin'].includes(data?.user?.role),
    }),
    [data, error, isLoading, login, logout, mutate, notify],
  )

  return (
    <AuthContext.Provider value={value}>
      {children}
      <Toast toast={toast} onClose={closeToast} />
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
