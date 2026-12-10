import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowUpRight, CheckCircle2, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Inbox, Info, RefreshCw, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { pageRange, pageWindow, readPage } from '../lib/pagination'
import { api, qs } from './adminApi'

// ---------- formatação ----------
export const fmtDate = value => (value ? new Date(value).toLocaleDateString('pt-BR') : '—')
export const fmtDateTime = value => (value ? new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—')
export const fmtNumber = value => (value ?? 0).toLocaleString('pt-BR')
export const STATUS_LABELS = { draft: 'Rascunho', review: 'Em revisão', published: 'Publicado', pending: 'Pendente', approved: 'Aprovado', rejected: 'Rejeitado' }

// ---------- proteção contra perda de alterações ----------
const UnsavedContext = createContext({ unsaved: false, setUnsaved: () => {} })
export const useUnsaved = () => useContext(UnsavedContext)
export function UnsavedProvider({ children }) {
  const [unsaved, setUnsaved] = useState(false)
  useEffect(() => { window.__logosUnsaved = unsaved; return () => { window.__logosUnsaved = false } }, [unsaved]) // lido por main.jsx para nunca recarregar com edição pendente
  useEffect(() => {
    if (!unsaved) return undefined
    const warn = event => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])
  const value = useMemo(() => ({ unsaved, setUnsaved }), [unsaved])
  return <UnsavedContext.Provider value={value}>{children}</UnsavedContext.Provider>
}
/** Retorna uma função que confirma a saída quando há alterações não salvas. */
export function useLeaveGuard() {
  const { unsaved } = useUnsaved()
  return useCallback(event => {
    if (unsaved && !window.confirm('Há alterações não salvas. Deseja sair mesmo assim?')) event.preventDefault()
  }, [unsaved])
}

// ---------- avisos ----------
const ToastContext = createContext(() => {})
export const useToast = () => useContext(ToastContext)
export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((message, type = 'success') => {
    const id = Math.random().toString(36).slice(2)
    setItems(list => [...list, { id, message, type }])
    window.setTimeout(() => setItems(list => list.filter(item => item.id !== id)), type === 'error' ? 7000 : 3800)
  }, [])
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="adm-toasts" aria-live="polite">
        {items.map(item => <div key={item.id} className={`adm-toast adm-toast-${item.type}`} role="status">{item.type === 'error' ? <AlertTriangle size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}<span>{item.message}</span></div>)}
      </div>
    </ToastContext.Provider>
  )
}

// ---------- blocos ----------
export function PageHeader({ title, subtitle, actions }) {
  return <div className="adm-page-head"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{actions && <div className="adm-page-actions">{actions}</div>}</div>
}
export const Card = ({ title, actions, children, className = '' }) => <section className={`adm-card ${className}`}>{(title || actions) && <header className="adm-card-head">{title && <h2>{title}</h2>}{actions}</header>}{children}</section>
export const StatCard = ({ label, value, hint, icon: Icon, to, accent }) => {
  const body = <>
    {Icon && <span className="adm-stat-icon" aria-hidden="true"><Icon size={19} /></span>}
    <span className="adm-stat-body"><span className="adm-stat-label">{label}</span><b className="adm-stat-value">{value}</b>{hint && <small>{hint}</small>}</span>
    {to && <ArrowUpRight className="adm-stat-go" size={16} aria-hidden="true" />}
  </>
  return to
    ? <Link className={`adm-stat adm-stat-link ${accent ? 'adm-stat-accent' : ''}`} to={to} aria-label={`${label}: ${value}${hint ? `, ${hint}` : ''}. Abrir.`}>{body}</Link>
    : <div className="adm-stat">{body}</div>
}
export const Badge = ({ tone = 'neutral', children }) => <span className={`adm-badge adm-badge-${tone}`}>{children}</span>
export const statusTone = status => ({ published: 'green', approved: 'green', draft: 'neutral', review: 'gold', pending: 'gold', rejected: 'red' }[status] || 'neutral')

export function Loading({ label = 'Carregando…' }) {
  return <div className="adm-loading" role="status" aria-busy="true"><span /><span /><span /><span className="sr-only">{label}</span></div>
}
export function Empty({ title = 'Nada por aqui ainda', children }) {
  return <div className="adm-empty"><Inbox size={28} aria-hidden="true" /><b>{title}</b>{children && <p>{children}</p>}</div>
}
export function Failure({ error, onRetry, title = 'Não foi possível carregar' }) {
  return <div className="adm-failure" role="alert"><AlertTriangle size={26} aria-hidden="true" /><b>{title}</b><p>{error?.message || 'Tente novamente em instantes.'}</p>{onRetry && <button className="adm-btn adm-btn-ghost" onClick={onRetry}><RefreshCw size={15} aria-hidden="true" /> Tentar novamente</button>}</div>
}
export const Notice = ({ tone = 'info', children, actions }) => <div className={`adm-notice adm-notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{tone === 'error' ? <AlertTriangle size={16} aria-hidden="true" /> : <Info size={16} aria-hidden="true" />}<div>{children}</div>{actions}</div>

export function Field({ label, hint, error, children, htmlFor, className = '' }) {
  return <div className={`adm-field ${error ? 'has-error' : ''} ${className}`}><label htmlFor={htmlFor}>{label}</label>{children}{hint && !error && <small>{hint}</small>}{error && <small className="adm-field-error">{error}</small>}</div>
}

export const PAGE_SIZES = [10, 20, 50, 100]

/** Paginação do painel: intervalo, páginas numeradas, primeira/anterior/próxima/última e registros por página. */
export function Pagination({ list, page = list?.page, count = list?.count, pageSize = list?.pageSize, onPage = list?.setPage, sizes = list?.sizes, onPageSize = list?.setPageSize, noun = null, edges = false }) {
  const { pages, from, to } = pageRange(page, pageSize, count)
  const go = target => () => { if (target !== page && target >= 1 && target <= pages) onPage(target) }
  const showSizes = sizes && onPageSize && count > Math.min(...sizes)
  const showEdges = edges || pages > 3 // noun: "Exibindo 1–10 de 87 anunciantes"; edges: primeira/última sempre que houver páginas
  const [one, many] = noun || ['registro', 'registros']
  return (
    <nav className={`adm-pagination${edges ? ' has-edges' : ''}`} aria-label={noun ? `Paginação de ${many}` : 'Paginação'}>
      <span className="adm-page-info" aria-live="polite">{count ? <>{noun ? 'Exibindo ' : ''}{fmtNumber(from)}–{fmtNumber(to)} de <b>{fmtNumber(count)}</b> {count === 1 ? one : many}</> : `0 ${many}`}</span>
      {pages > 1 && (
        <div className="adm-pages">
          {showEdges && <button type="button" className="adm-page-btn adm-page-edge" disabled={page <= 1} onClick={go(1)} aria-label="Primeira página" title="Primeira página"><ChevronsLeft size={16} /></button>}
          <button type="button" className="adm-page-btn" disabled={page <= 1} onClick={go(page - 1)} aria-label="Página anterior" title="Página anterior"><ChevronLeft size={16} /></button>
          {pageWindow(page, pages).map(item => typeof item === 'string'
            ? <span key={item} className="adm-page-gap" aria-hidden="true">…</span>
            : <button type="button" key={item} className={`adm-page-btn adm-page-num ${item === page ? 'is-current' : ''}`} aria-current={item === page ? 'page' : undefined} aria-label={`Página ${item}${item === page ? ', atual' : ''}`} onClick={go(item)}>{item}</button>)}
          <span className="adm-page-compact" aria-hidden="true">{page} / {pages}</span>
          <button type="button" className="adm-page-btn" disabled={page >= pages} onClick={go(page + 1)} aria-label="Próxima página" title="Próxima página"><ChevronRight size={16} /></button>
          {showEdges && <button type="button" className="adm-page-btn adm-page-edge" disabled={page >= pages} onClick={go(pages)} aria-label="Última página" title="Última página"><ChevronsRight size={16} /></button>}
        </div>
      )}
      {showSizes && <label className="adm-page-size">Por página<select value={pageSize} onChange={event => onPageSize(Number(event.target.value))}>{sizes.map(size => <option key={size} value={size}>{size}</option>)}</select></label>}
    </nav>
  )
}

const modalStack = [] // modais abertos, do mais antigo ao mais novo: Esc fecha só o do topo (modal dentro de modal)

export function Modal({ title, onClose, children, size = 'md', footer }) {
  const ref = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose // o efeito abaixo roda só ao abrir: não reposiciona o foco a cada renderização do pai
  useEffect(() => {
    const token = {}
    modalStack.push(token)
    const onKey = event => { if (event.key === 'Escape' && modalStack[modalStack.length - 1] === token) closeRef.current?.() }
    document.addEventListener('keydown', onKey)
    const previous = document.activeElement
    ;(ref.current?.querySelector('[data-autofocus]') || ref.current?.querySelector('input,select,textarea,button'))?.focus({ preventScroll: true })
    // preventScroll: devolver o foco a um elemento alto (o texto do editor) não pode mover a página
    return () => { document.removeEventListener('keydown', onKey); modalStack.splice(modalStack.indexOf(token), 1); previous?.focus?.({ preventScroll: true }) }
  }, [])
  return (
    <div className="adm-modal-backdrop" role="dialog" aria-modal="true" aria-label={title} onMouseDown={event => { if (event.target === event.currentTarget) closeRef.current?.() }}>
      <div className={`adm-modal adm-modal-${size}`} ref={ref}>
        <header className="adm-modal-head"><h2>{title}</h2><button className="adm-icon-btn" onClick={onClose} aria-label="Fechar"><X size={18} /></button></header>
        <div className="adm-modal-body">{children}</div>
        {footer && <footer className="adm-modal-foot">{footer}</footer>}
      </div>
    </div>
  )
}

export function ConfirmDialog({ title, children, confirmLabel = 'Confirmar', tone = 'primary', busy, onConfirm, onCancel }) {
  return (
    <Modal title={title} onClose={onCancel} size="sm" footer={<><button className="adm-btn adm-btn-ghost" onClick={onCancel}>Cancelar</button><button className={`adm-btn ${tone === 'danger' ? 'adm-btn-danger' : 'adm-btn-primary'}`} disabled={busy} onClick={onConfirm}>{busy ? 'Aguarde…' : confirmLabel}</button></>}>
      <div className="adm-confirm-text">{children}</div>
    </Modal>
  )
}

// ---------- listas paginadas ----------
/**
 * Listagem paginada pelo backend. Com url=true (padrão) a página (?page) e o tamanho (?page_size) ficam na URL:
 * Voltar/Avançar e o retorno da edição restauram a mesma página. Filtros alterados voltam à página 1.
 * Página inexistente (ex.: após excluir o último registro dela) é trocada pela última página válida.
 */
export function useAdminList(path, params = {}, { pageSize: defaultSize = 20, enabled = true, url = true, sizes = null } = {}) {
  const [search, setSearch] = useSearchParams()
  const [local, setLocal] = useState({ page: 1, size: defaultSize })
  const rawSize = Number(search.get('page_size'))
  const page = url ? readPage(search.get('page')) : local.page
  const pageSize = url ? (sizes?.includes(rawSize) ? rawSize : defaultSize) : local.size
  const [state, setState] = useState({ status: 'loading', rows: [], count: 0, error: null })
  const [nonce, setNonce] = useState(0)
  const key = JSON.stringify(params)
  const writeUrl = useCallback((changes, replace) => setSearch(previous => {
    const next = new URLSearchParams(previous)
    Object.entries(changes).forEach(([name, value]) => (value === null ? next.delete(name) : next.set(name, String(value))))
    return next
  }, { replace }), [setSearch])
  const setPage = useCallback((value, { replace = false } = {}) => {
    if (!url) { setLocal(current => ({ ...current, page: value })); return }
    writeUrl({ page: value > 1 ? value : null }, replace)
    if (!replace) window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [url, writeUrl])
  const setPageSize = useCallback(value => {
    if (!url) { setLocal({ page: 1, size: value }); return }
    writeUrl({ page_size: value === defaultSize ? null : value, page: null }, true)
  }, [url, writeUrl, defaultSize])
  // Filtros alterados (não na montagem: o retorno da edição preserva a página) → página 1.
  const previousKey = useRef(key)
  const skipStalePage = useRef(false) // lista com página local: não consulta a página antiga com os filtros novos
  useEffect(() => {
    if (previousKey.current === key) return
    previousKey.current = key
    if (page !== 1) { skipStalePage.current = !url; setPage(1, { replace: true }) }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!enabled) return undefined
    if (skipStalePage.current) { skipStalePage.current = false; return undefined }
    let active = true
    setState(current => ({ ...current, status: current.rows.length ? 'refreshing' : 'loading', error: null }))
    api.get(`${path}${qs({ ...params, page, page_size: pageSize })}`)
      .then(data => { if (active) setState({ status: 'success', rows: data.results ?? data, count: data.count ?? (data.length || 0), error: null }) })
      .catch(async error => {
        if (!active) return
        if (error.status === 404 && page > 1) {
          try {
            const first = await api.get(`${path}${qs({ ...params, page: 1, page_size: pageSize })}`)
            if (active) setPage(Math.max(1, Math.ceil((first.count || 0) / pageSize)), { replace: true })
            return
          } catch { /* cai no erro abaixo */ }
        }
        if (active) setState({ status: 'error', rows: [], count: 0, error })
      })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key, page, pageSize, nonce, enabled])
  const reload = useCallback(() => setNonce(value => value + 1), [])
  return { ...state, page, setPage, reload, pageSize, setPageSize, sizes }
}

export { useDebounced } from '../hooks/useDebounced' // espera padrão de 600 ms, Enter imediato, X imediato

export function ListState({ list, empty, children }) {
  if (list.status === 'loading') return <Loading />
  if (list.status === 'error') return <Failure error={list.error} onRetry={list.reload} />
  if (!list.rows.length) return <div className="adm-list-body is-empty">{empty}</div>
  // Durante uma nova consulta os resultados anteriores continuam visíveis, esmaecidos discretamente.
  return <div className={`adm-list-body ${list.status === 'refreshing' ? 'is-refreshing' : ''}`} aria-busy={list.status === 'refreshing'}>{children}</div>
}

/**
 * Filtros da listagem guardados na URL (?status=...&ordering=...). Alterá-los usa replace (não polui o histórico) e,
 * ao voltar de outra página (editar, módulo etc.), a listagem reaparece exatamente com os mesmos filtros.
 */
export function useUrlFilters(defaults, allowed = {}) {
  const [params, setParams] = useSearchParams()
  const filters = {}
  Object.keys(defaults).forEach(key => {
    const raw = params.get(key)
    filters[key] = raw !== null && (!allowed[key] || allowed[key].includes(raw)) ? raw : defaults[key]
  })
  const set = useCallback((key, value) => {
    setParams(previous => {
      const next = new URLSearchParams(previous)
      if (value === '' || value === null || value === undefined || value === defaults[key]) next.delete(key); else next.set(key, value)
      next.delete('page')
      return next
    }, { replace: true })
  }, [setParams]) // eslint-disable-line react-hooks/exhaustive-deps
  // Várias chaves numa única atualização: duas chamadas seguidas de setSearchParams usam o mesmo estado antigo
  // e a segunda apagava a primeira (causa do filtro por categoria não permanecer).
  const setMany = useCallback(changes => {
    setParams(previous => {
      const next = new URLSearchParams(previous)
      Object.entries(changes).forEach(([key, value]) => {
        if (value === '' || value === null || value === undefined || value === defaults[key]) next.delete(key); else next.set(key, value)
      })
      next.delete('page')
      return next
    }, { replace: true })
  }, [setParams]) // eslint-disable-line react-hooks/exhaustive-deps
  const clear = useCallback(() => {
    setParams(previous => { const next = new URLSearchParams(previous); Object.keys(defaults).forEach(key => next.delete(key)); next.delete('page'); return next }, { replace: true })
  }, [setParams]) // eslint-disable-line react-hooks/exhaustive-deps
  return [filters, set, { setMany, clear }]
}
