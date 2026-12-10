import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { LockKeyhole, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { AdminError, adminEvents, adminSession, api, requestAdminKeyFromOtherTab } from './adminApi'

const SessionContext = createContext(null)
export const useAdmin = () => useContext(SessionContext)

const HEARTBEAT_MS = 4 * 60 * 1000

/** Estado da autorização administrativa: ready | needs-password | forbidden | error | checking. */
export function AdminSessionProvider({ children }) {
  const { user, loading } = useAuth()
  const [status, setStatus] = useState('checking')
  const [caps, setCaps] = useState(null)
  const [lock, setLock] = useState(null) // { reason } quando a autorização expira com a página aberta (o conteúdo em edição é preservado)
  const [unlockTick, setUnlockTick] = useState(0)
  const lastHuman = useRef(Date.now())

  const applyCaps = useCallback(data => setCaps(data), [])

  useEffect(() => {
    if (loading) return
    if (!user) { setStatus('anonymous'); return }
    if (!user.can_access_admin) { setStatus('forbidden'); return }
    let alive = true
    const check = () => api.get('/session/').then(data => { applyCaps(data); setStatus('ready') }).catch(error => {
      if (error.status === 401 && error.code?.startsWith('admin_session')) setStatus('needs-password')
      else if (error.status === 403) setStatus('forbidden')
      else setStatus('error')
    })
    // aba nova (link com noopener): tenta receber a autorização de outra aba do painel antes de pedir a senha
    Promise.resolve(adminSession.get() || requestAdminKeyFromOtherTab()).then(key => { if (!alive) return; if (key) check(); else setStatus('needs-password') })
    return () => { alive = false }
  }, [loading, user, applyCaps])

  useEffect(() => {
    const onLost = event => {
      const error = event.detail
      if (error?.code?.startsWith('admin_session')) setLock({ reason: error.code })
    }
    adminEvents.addEventListener('session-lost', onLost)
    return () => adminEvents.removeEventListener('session-lost', onLost)
  }, [])

  // Atividade humana mantém a autorização viva (o autosave não conta).
  useEffect(() => {
    if (status !== 'ready') return undefined
    const mark = () => { lastHuman.current = Date.now() }
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    events.forEach(name => window.addEventListener(name, mark, { passive: true }))
    const timer = window.setInterval(() => {
      if (!lock && Date.now() - lastHuman.current < HEARTBEAT_MS) api.get('/session/').then(applyCaps).catch(() => {})
    }, HEARTBEAT_MS)
    return () => { events.forEach(name => window.removeEventListener(name, mark)); window.clearInterval(timer) }
  }, [status, lock, applyCaps])

  const unlock = useCallback(async password => {
    const data = await api.post('/session/', { password })
    adminSession.set(data.admin_session)
    applyCaps(data)
    setStatus('ready')
    setLock(null)
    setUnlockTick(value => value + 1)
  }, [applyCaps])

  const endSession = useCallback(async () => {
    try { await api.del('/session/') } catch { /* já encerrada */ }
    adminSession.clear()
  }, [])

  const can = useCallback(perm => Boolean(caps?.is_superuser || caps?.perms?.includes(perm)), [caps])
  const value = useMemo(() => ({ status, caps, lock, unlock, endSession, can, unlockTick, setCaps: applyCaps }), [status, caps, lock, unlock, endSession, can, unlockTick, applyCaps])
  return <SessionContext.Provider value={value}>{children}{status === 'ready' && lock && <SessionLockModal />}</SessionContext.Provider>
}

export function PasswordForm({ onSubmit, title, description, cancel }) {
  const [password, setPassword] = useState('')
  const [state, setState] = useState({ busy: false, error: '' })
  const submit = async event => {
    event.preventDefault()
    setState({ busy: true, error: '' })
    try { await onSubmit(password) } catch (error) { setState({ busy: false, error: error instanceof AdminError ? error.message : 'Não foi possível confirmar a senha.' }); return }
    setState({ busy: false, error: '' })
  }
  return (
    <form className="adm-lock-form" onSubmit={submit}>
      <span className="adm-lock-icon"><LockKeyhole size={22} aria-hidden="true" /></span>
      <h2>{title}</h2>
      <p>{description}</p>
      <label htmlFor="adm-password">Senha</label>
      <input id="adm-password" type="password" autoComplete="current-password" autoFocus required value={password} onChange={event => setPassword(event.target.value)} />
      {state.error && <p className="adm-form-error" role="alert">{state.error}</p>}
      <div className="adm-lock-actions">
        <button className="adm-btn adm-btn-primary" disabled={state.busy}><ShieldCheck size={16} aria-hidden="true" /> {state.busy ? 'Confirmando…' : 'Confirmar e continuar'}</button>
        {cancel}
      </div>
    </form>
  )
}

function SessionLockModal() {
  const { unlock, lock } = useAdmin()
  const idle = lock.reason === 'admin_session_idle'
  return (
    <div className="adm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Autorização administrativa expirada">
      <div className="adm-modal adm-modal-sm">
        <PasswordForm
          title={idle ? 'Sessão pausada por inatividade' : 'Autorização administrativa expirada'}
          description="Seu conteúdo em edição foi preservado nesta página. Confirme sua senha para continuar de onde parou."
          onSubmit={unlock}
          cancel={<Link className="adm-btn adm-btn-ghost" to="/">Ir para o site</Link>}
        />
      </div>
    </div>
  )
}

export const BADGES_EVENT = 'badges-refresh'
/** Pede a atualização imediata dos contadores do menu (após moderar comentário ou ler mensagem). */
export const refreshBadges = () => adminEvents.dispatchEvent(new Event(BADGES_EVENT))

const BADGES_MS = 30 * 1000
/** Contadores reais do dashboard (comentários pendentes / mensagens não lidas). Consultas em segundo plano: não prolongam a sessão. */
export function useMenuBadges(enabled) {
  const [badges, setBadges] = useState({ comments: 0, contacts: 0 })
  const busy = useRef(false)
  const load = useCallback(async () => {
    if (busy.current || document.visibilityState === 'hidden') return
    busy.current = true
    try {
      const data = await api.get('/dashboard/', { background: true })
      setBadges({ comments: data.comments?.pending ?? 0, contacts: data.contacts?.unread ?? 0 })
    } catch { /* mantém o último valor */ } finally { busy.current = false }
  }, [])
  useEffect(() => {
    if (!enabled) return undefined
    load()
    const timer = window.setInterval(load, BADGES_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    let wait
    const onRefresh = () => { window.clearTimeout(wait); wait = window.setTimeout(load, 150) }
    document.addEventListener('visibilitychange', onVisible)
    adminEvents.addEventListener(BADGES_EVENT, onRefresh)
    return () => { window.clearInterval(timer); window.clearTimeout(wait); document.removeEventListener('visibilitychange', onVisible); adminEvents.removeEventListener(BADGES_EVENT, onRefresh) }
  }, [enabled, load])
  return badges
}
