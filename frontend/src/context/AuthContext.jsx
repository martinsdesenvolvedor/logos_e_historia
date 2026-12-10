import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { SESSION_KEY, SESSION_LOST, discardLegacyToken, get, post, sessionMarker } from '../api'
import { adminSession } from '../admin/adminApi'
const AuthContext = createContext(null)
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null); const [loading, setLoading] = useState(() => Boolean(sessionMarker.get())); const [sessionEnded, setSessionEnded] = useState(false)
  useEffect(() => {
    if (discardLegacyToken()) setSessionEnded(true)
    const sync = () => {
      const marker = sessionMarker.get()
      if (!marker) { setUser(null); setLoading(false); return }
      get('/auth/me/')
        .then(data => { if (sessionMarker.get() === marker) setUser(data) })
        .catch(error => { if (error.status === 401 && sessionMarker.get() === marker) { sessionMarker.clear(); setUser(null); setSessionEnded(true) } })
        .finally(() => setLoading(false))
    }
    const lost = () => { setUser(null); setSessionEnded(true) }
    // login ou logout em outra aba do mesmo navegador (o painel fica como está, para não perder o que se edita nele)
    const otherTab = event => { if (event.key === SESSION_KEY && !window.location.pathname.startsWith('/painel-admin')) sync() }
    sync()
    window.addEventListener(SESSION_LOST, lost); window.addEventListener('storage', otherTab)
    return () => { window.removeEventListener(SESSION_LOST, lost); window.removeEventListener('storage', otherTab) }
  }, [])
  const enter = useCallback(data => { sessionMarker.set(data.session); if (data.admin_session) adminSession.set(data.admin_session); setSessionEnded(false); setUser(data.user); return data.user }, [])
  const login = useCallback(async credentials => enter(await post('/auth/login/', credentials)), [enter])
  const activate = useCallback(async (uid, token) => enter(await post(`/auth/activate/${uid}/${token}/`)), [enter])
  const logout = useCallback(async () => {
    const key = adminSession.get()
    const leave = () => post('/auth/logout/', {}, key ? { 'X-Admin-Session': key } : {})
    try {
      try { await leave() } catch (error) { if (error.status !== 403) throw error; await get('/auth/me/'); await leave() } // renova o CSRF e repete
    } catch (error) {
      if (error.status !== 401) { window.alert('Não foi possível sair agora: o servidor não confirmou o encerramento. Verifique a conexão e tente novamente.'); return }
    }
    sessionMarker.clear(); adminSession.clear(); setSessionEnded(false); setUser(null)
    Object.keys(sessionStorage).filter(name => name.startsWith('logos-comment-draft:')).forEach(name => sessionStorage.removeItem(name))
  }, [])
  const value = useMemo(() => ({ user, loading, sessionEnded, login, activate, logout }), [activate, loading, login, logout, sessionEnded, user])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
export function useAuth() { const context = useContext(AuthContext); if (!context) throw new Error('useAuth precisa estar dentro de AuthProvider'); return context }
