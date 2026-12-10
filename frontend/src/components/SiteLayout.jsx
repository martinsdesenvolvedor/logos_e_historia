import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigationType } from 'react-router-dom'
import { ArrowUp, ChevronDown, ChevronRight, Cookie, LogOut, Search, UserRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { MenuToggle, MobileMenu, NavItem } from './MobileMenu'
import { NavSearch } from './SiteSearch'
import { requestsInFlight } from '../api'
import { AnalyticsTracker } from './AnalyticsTracker'
import { CookieConsent } from './CookieConsent'
import { openCookiePreferences } from '../lib/consent'
import { hereAsReturn } from '../lib/returnTo'
import parchmentImg from '../assets/transicao/pergaminho.webp'
import { ACCOUNT_NAV, ADMIN_LINK, FOOTER_NAV, MAIN_NAV, isGroupActive, isItemActive, visibleFor } from '../lib/navigation'

export function Logo() {
  return (
    <Link to="/" className="logo" aria-label="Logos & História — início">
      <img src="/logo.png" alt="" width="48" height="48" />
      <span><b>LÓGOS <i>&</i> HISTÓRIA</b><small>Fé · conhecimento · verdade</small></span>
    </Link>
  )
}

const NAV_ICON = { size: 17, strokeWidth: 1.8, 'aria-hidden': true }

function AccountMenu({ user, logout, onNavigate }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)
  const triggerRef = useRef(null)
  const name = (user.name || '').trim()
  const firstName = name.split(/\s+/)[0]
  const initial = firstName ? firstName.charAt(0).toLocaleUpperCase('pt-BR') : ''

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = event => { if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false) }
    const onKeyDown = event => { if (event.key === 'Escape') { setOpen(false); triggerRef.current?.focus() } }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('mousedown', onPointerDown); document.removeEventListener('keydown', onKeyDown) }
  }, [open])
  useEffect(() => { if (open) wrapRef.current?.querySelector('[role="menuitem"]')?.focus() }, [open])

  const signOut = async () => { setOpen(false); onNavigate?.(); try { await logout() } catch { /* sessão local já encerrada */ } }
  const avatar = initial || <UserRound size={18} strokeWidth={1.8} />

  return (
    <div className="account-menu" ref={wrapRef}>
      <button ref={triggerRef} type="button" className="account-trigger" aria-haspopup="menu" aria-expanded={open} aria-controls="account-dropdown" aria-label={firstName ? `Menu da conta de ${name}` : 'Menu da conta'} onClick={() => setOpen(value => !value)} onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true) } }}>
        <span className="account-avatar" aria-hidden="true">{avatar}</span>
        <span className="account-text">
          <b>{firstName ? `Olá, ${firstName}!` : 'Minha conta'}</b>
          <small><i className="account-dot" aria-hidden="true" />{firstName ? 'Minha conta' : 'Sessão ativa'}</small>
        </span>
        <ChevronDown className="account-chevron" size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      <div id="account-dropdown" className={`account-dropdown${open ? ' open' : ''}`} role="menu" aria-label="Menu da conta">
        <div className="account-id" role="presentation">
          <span className="account-avatar" aria-hidden="true">{avatar}</span>
          <span><b>{name || 'Minha conta'}</b><small><i className="account-dot" aria-hidden="true" />Sessão ativa</small></span>
        </div>
        {ACCOUNT_NAV.map(item => item.soon
          ? <span key={item.label} className="account-item is-soon" aria-disabled="true"><item.icon size={16} strokeWidth={1.8} aria-hidden="true" />{item.label}<em>Em breve</em></span>
          : <Link key={item.label} role="menuitem" className="account-item" to={item.to} onClick={() => setOpen(false)}><item.icon size={16} strokeWidth={1.8} aria-hidden="true" />{item.label}<ChevronRight className="account-item-go" size={15} aria-hidden="true" /></Link>)}
        {visibleFor([ADMIN_LINK], user).map(item => <div key={item.label} className="account-admin"><hr className="account-sep" /><Link role="menuitem" className="account-item" to={item.to} onClick={() => setOpen(false)}><item.icon size={16} strokeWidth={1.8} aria-hidden="true" />{item.label}<ChevronRight className="account-item-go" size={15} aria-hidden="true" /></Link></div>)}
        <hr className="account-sep" />
        <button type="button" role="menuitem" className="account-item" onClick={signOut}><LogOut size={16} strokeWidth={1.8} aria-hidden="true" />Sair da conta</button>
      </div>
    </div>
  )
}

function DesktopGroup({ item, open, onToggle, onHover, onClose }) {
  const location = useLocation()
  const wrapRef = useRef(null)
  const btnRef = useRef(null)
  const active = isGroupActive(item, location)
  const id = `nav-drop-${item.key}`
  const viaKeyboard = useRef(false)
  useEffect(() => { // foco no primeiro link só quando aberto pelo teclado (mouse não rouba o foco)
    if (open && viaKeyboard.current) wrapRef.current?.querySelector('.nav-drop a')?.focus({ preventScroll: true })
    viaKeyboard.current = false
  }, [open])
  const onKeyDown = event => {
    if (event.key === 'ArrowDown' && !open && event.target === btnRef.current) { event.preventDefault(); viaKeyboard.current = true; onToggle() }
    if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp') && event.target !== btnRef.current) {
      event.preventDefault()
      const links = [...wrapRef.current.querySelectorAll('.nav-drop a')]
      const index = links.indexOf(document.activeElement)
      links[(index + (event.key === 'ArrowDown' ? 1 : links.length - 1)) % links.length]?.focus()
    }
  }
  return (
    <div className={`nav-group${open ? ' is-open' : ''}`} ref={wrapRef} data-nav-group onKeyDown={onKeyDown} onMouseEnter={onHover}>
      <button ref={btnRef} type="button" className={`nav-group-btn${active ? ' active' : ''}`} aria-expanded={open} aria-controls={id} onClick={event => { viaKeyboard.current = event.detail === 0; onToggle() }}>
        <item.icon {...NAV_ICON} />{item.label}<ChevronDown className="nav-group-chevron" size={15} strokeWidth={2} aria-hidden="true" />
      </button>
      <div id={id} className="nav-drop" hidden={!open}>
        <p className="nav-drop-label">{item.label}</p>
        <ul>{item.children.map(child => {
          const childActive = isItemActive(child, location, item.children)
          return <li key={child.label}>{child.soon
            ? <span className="nav-drop-item is-soon" aria-disabled="true"><child.icon size={17} strokeWidth={1.8} aria-hidden="true" /><span><b>{child.label}</b>{child.description && <small>{child.description}</small>}</span><em>Em breve</em></span>
            : <Link className={`nav-drop-item${childActive ? ' active' : ''}`} aria-current={childActive ? 'page' : undefined} to={child.to} onClick={onClose}><child.icon size={17} strokeWidth={1.8} aria-hidden="true" /><span><b>{child.label}</b>{child.description && <small>{child.description}</small>}</span><ChevronRight className="nav-drop-go" size={16} aria-hidden="true" /></Link>}</li>
        })}</ul>
      </div>
    </div>
  )
}

export function Header() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const { user, logout } = useAuth()
  const toggleRef = useRef(null)
  const [openGroup, setOpenGroup] = useState(null) // apenas um dropdown principal aberto por vez
  const location = useLocation()
  useEffect(() => setOpenGroup(null), [pathname, location.hash])
  useEffect(() => {
    if (!openGroup) return undefined
    const onDown = event => { if (!event.target.closest?.('[data-nav-group]')) setOpenGroup(null) }
    const onKey = event => { // Escape fecha mesmo com o foco fora do grupo e devolve o foco ao botão
      if (event.key !== 'Escape') return
      const btn = document.querySelector(`[aria-controls="nav-drop-${openGroup}"]`)
      setOpenGroup(null)
      btn?.focus({ preventScroll: true })
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [openGroup])

  useEffect(() => setOpen(false), [pathname])
  useEffect(() => { // ao voltar para a largura de desktop, o painel mobile é fechado
    const media = window.matchMedia('(min-width: 901px)')
    const onChange = event => { if (event.matches) setOpen(false) }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  useEffect(() => {
    document.body.classList.toggle('menu-open', open)
    return () => document.body.classList.remove('menu-open')
  }, [open])


  return (
    <header className="site-header">
      <div className="shell nav">
        <Logo />
        <MenuToggle ref={toggleRef} className="menu" open={open} aria-controls="mobile-navigation" onClick={() => setOpen(value => !value)} />
        <nav id="main-navigation" className={open ? 'open' : ''} aria-label="Navegação principal">
          <div className="nav-links">
          {MAIN_NAV.map(item => item.children
            ? <DesktopGroup key={item.key} item={item} open={openGroup === item.key} onToggle={() => setOpenGroup(current => (current === item.key ? null : item.key))} onHover={() => setOpenGroup(current => (current && current !== item.key ? item.key : current))} onClose={() => setOpenGroup(null)} />
            : <NavLink key={item.key} to={item.to} end={item.end}><item.icon {...NAV_ICON} />{item.label}</NavLink>)}
          </div>
          <NavSearch icon={<Search {...NAV_ICON} size={16} />} />
          <div className="account-slot">
            {user ? <AccountMenu user={user} logout={logout} onNavigate={() => setOpen(false)} /> : <Link className="account-link" to="/entrar" state={{ from: hereAsReturn(location) }}><UserRound {...NAV_ICON} />Entrar</Link>}
          </div>
        </nav>
      </div>
      <MobileMenu open={open} onClose={() => setOpen(false)} user={user} logout={logout} Logo={Logo} returnFocusRef={toggleRef} />
    </header>
  )
}

export function Footer() {
  const toTop = () => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  return (
    <footer className="site-footer">
      <div className="shell footer-grid">
        <div className="footer-brand"><Logo /><p>Conhecimento que atravessa os séculos. Teologia e história com rigor, clareza e fé.</p></div>
        {FOOTER_NAV.map(column => (
          <nav key={column.title} aria-label={column.title} className="footer-col"><h4>{column.title}</h4>
            <ul>{column.items.map(item => <li key={item.label}><NavItem item={item} className="footer-link" /></li>)}
              {column.items.some(item => item.to === '/privacidade') && <li><button type="button" className="footer-link" onClick={openCookiePreferences}><Cookie size={16} strokeWidth={1.8} aria-hidden="true" />Preferências de cookies</button></li>}</ul>
          </nav>
        ))}
      </div>
      <div className="shell copyright"><span>© {new Date().getFullYear()} Lógos & História.<br />Conteúdo de W. Martins. Todos os direitos reservados.</span><button type="button" className="to-top" onClick={toTop}><ArrowUp size={15} aria-hidden="true" />Voltar ao topo</button></div>
    </footer>
  )
}

const SCROLL_KEY = 'logos-scroll-positions'
const readPositions = () => { try { return JSON.parse(sessionStorage.getItem(SCROLL_KEY) || '{}') } catch { return {} } }

/** Posição do elemento na página sem transformações (as animações de entrada deslocam o desenho, não o layout). */
function layoutTop(node) {
  let top = 0
  for (let n = node; n; n = n.offsetParent) top += n.offsetTop
  return top
}

/** Âncora da leitura: o elemento visível no terço superior da tela (caminho de índices a partir de <main>) e sua distância ao topo. */
function readingAnchor() {
  const main = document.querySelector('main')
  const el = main && document.elementFromPoint(window.innerWidth / 2, Math.round(window.innerHeight * 0.4))
  if (!el || !main.contains(el) || el === main) return null
  const path = []
  for (let node = el; node && node !== main && path.length < 14; node = node.parentElement) path.unshift([...node.parentElement.children].indexOf(node))
  return { path, offset: Math.round(layoutTop(el) - window.scrollY) }
}

function anchorTop(saved) {
  if (!Array.isArray(saved?.path) || !Number.isFinite(saved.offset)) return null // sem âncora: vale a posição salva
  let node = document.querySelector('main')
  for (const index of saved.path) { node = node?.children?.[index]; if (!node) return null }
  return node ? layoutTop(node) - saved.offset : null
}

const STABLE_FRAMES = 3 // quadros seguidos sem carregamento pendente e com a altura da página estável
const MAX_WAIT = 5000 // carregamento lento: o véu permanece até aqui e a página é revelada de qualquer forma
const SETTLE_AFTER = 1500 // após revelar: imagens que terminam de carregar não deslocam o trecho do leitor

const MARK_DELAY = 300 // carregamento rápido (até 300 ms): só o fade do véu; depois disso entra o pergaminho
const MIN_SHOW = 620 // uma vez exibido, o pergaminho termina de se abrir antes de sair (evita aparecer só por um instante); 0 com movimento reduzido
const LEAVE_MS = 560 // duração da saída (pergaminho + véu)
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

let primeMark = () => {}

/**
 * Pergaminho da transição: uma única imagem realista (WebP com transparência, fornecida para o portal) usada em três
 * camadas — folha, rolo esquerdo e rolo direito — recortadas por clip-path. CSS só anima (transform, opacity, clip-path):
 * os rolos partem juntos do centro e se afastam enquanto a folha se revela entre eles. A imagem entra depois do
 * carregamento da página (sem competir com a Home), fica no DOM e não é baixada de novo a cada navegação.
 */
function ScrollMark() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const go = () => setOn(true)
    primeMark = go
    const idle = () => (window.requestIdleCallback ? window.requestIdleCallback(go, { timeout: 2500 }) : window.setTimeout(go, 1200))
    if (document.readyState === 'complete') idle()
    else window.addEventListener('load', idle, { once: true })
    return () => { primeMark = () => {}; window.removeEventListener('load', idle) }
  }, [])
  const img = cls => on && <img className={cls} src={parchmentImg} alt="" decoding="async" draggable="false" />
  const mask = on ? { WebkitMaskImage: `url(${parchmentImg})`, maskImage: `url(${parchmentImg})` } : undefined
  return (
    <div className="pv-exit">
      <div className="pv-stage">
        <span className="pv-shadow" />
        <div className="pv-sheet">{img('pv-img')}<span className="pv-light" style={mask} /></div>
        <span className="pv-roll pv-roll-l">{img('pv-img')}</span>
        <span className="pv-roll pv-roll-r">{img('pv-img')}</span>
      </div>
    </div>
  )
}

let leaveTimer = 0
let markTimer = 0
let markShownAt = 0 // instante em que o pergaminho apareceu (0 = não exibido nesta transição)
/**
 * Véu: cobre na hora (garantia contra posições intermediárias) e sai com fade. O pergaminho (classe has-mark) só entra
 * se a página ainda não estiver pronta após MARK_DELAY; se já estiver visível (navegações seguidas), continua sem reiniciar.
 */
const cover = veil => {
  window.clearTimeout(leaveTimer)
  window.clearTimeout(markTimer)
  const showing = veil.classList.contains('has-mark')
  veil.classList.remove('is-leaving')
  veil.classList.add('is-active')
  primeMark()
  if (showing) return
  markShownAt = 0
  markTimer = window.setTimeout(() => {
    if (!veil.classList.contains('is-active')) return
    veil.classList.add('has-mark')
    markShownAt = performance.now()
  }, MARK_DELAY)
}
const uncover = veil => {
  window.clearTimeout(markTimer)
  if (!veil?.classList.contains('is-active')) return
  veil.classList.add('is-leaving')
  veil.classList.remove('is-active')
  window.clearTimeout(leaveTimer)
  leaveTimer = window.setTimeout(() => { veil.classList.remove('is-leaving', 'has-mark'); markShownAt = 0 }, reducedMotion() ? 0 : LEAVE_MS)
}

/**
 * Rolagem e transição entre páginas:
 * - navegação nova (link): topo da página;
 * - Voltar/Avançar: o leitor volta ao mesmo trecho em que estava (posição + elemento visível como âncora);
 * - troca de página (caminho diferente): um véu creme com o pergaminho cobre a página nova enquanto ela se monta
 *   (rota sob demanda, dados da API); quando não há carregamento pendente e a altura se estabiliza, a posição é aplicada
 *   uma única vez e a página é revelada com fade. Assim nenhuma posição intermediária chega a ser pintada.
 *   Pronta em até MARK_DELAY (300 ms): só o fade. Mais lenta: o pergaminho entra e, uma vez visível, fica no mínimo
 *   MIN_SHOW (para não ser cortado no meio nem piscar); rolar, tocar ou teclar revela na hora.
 * - filtros, pesquisa, paginação e carrosséis (mesma página): sem véu; filtros com replace não rolam nem tiram o foco.
 * A restauração automática do navegador fica desligada para não competir.
 */
export function ScrollManager() {
  const location = useLocation()
  const { pathname, search, key } = location
  const navigationType = useNavigationType()
  const previousPath = useRef(pathname)
  const keyRef = useRef(key)
  const restoring = useRef(false)
  const mounted = useRef(false)
  const session = useRef(null)
  const veilRef = useRef(null)
  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'
    let frame = 0
    const saveNow = () => {
      if (restoring.current) return
      const positions = readPositions()
      positions[keyRef.current] = { y: Math.round(window.scrollY), ...readingAnchor() }
      const keys = Object.keys(positions)
      if (keys.length > 60) keys.slice(0, keys.length - 60).forEach(k => delete positions[k])
      try { sessionStorage.setItem(SCROLL_KEY, JSON.stringify(positions)) } catch { /* armazenamento indisponível */ }
    }
    const save = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(saveNow) }
    window.addEventListener('scroll', save, { passive: true })
    document.addEventListener('click', saveNow, true) // antes de seguir um link: posição e âncora atualizadas
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', save); document.removeEventListener('click', saveNow, true); session.current?.stop(true) }
  }, [])
  useLayoutEffect(() => {
    const samePage = previousPath.current === pathname
    previousPath.current = pathname
    keyRef.current = key
    // Filtros e pesquisa atualizam a URL com replace na mesma página: não rolar, não tirar o foco nem interromper a transição.
    if (samePage && navigationType === 'REPLACE') return
    session.current?.stop(false)
    document.querySelector('main')?.focus({ preventScroll: true })
    // 1º carregamento: só restaura em recarga ou Voltar/Avançar do navegador (abrir o site pelo endereço começa no topo)
    const first = !mounted.current
    mounted.current = true
    const entry = first ? performance.getEntriesByType?.('navigation')?.[0]?.type : 'back_forward'
    const saved = navigationType === 'POP' && (entry === 'back_forward' || entry === 'reload') ? readPositions()[key] : undefined
    const fallback = typeof saved === 'number' ? saved : saved?.y
    const restore = Boolean(fallback)
    const veil = veilRef.current
    const veiled = Boolean(veil) && (first ? restore : !samePage)
    if (!restore) window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    if (!restore && !veiled) { uncover(veil); session.current = null; return }

    const apply = () => {
      if (!restore) return
      const anchored = typeof saved === 'object' ? anchorTop(saved) : null
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
      window.scrollTo({ top: Math.min(Math.max(0, anchored ?? fallback), max), left: 0, behavior: 'instant' })
    }
    let done = false
    let revealed = !veiled
    let frame = 0
    let timer = 0
    let hold = 0
    const started = performance.now()
    const minShow = reducedMotion() ? 0 : MIN_SHOW
    const observer = restore ? new ResizeObserver(apply) : null
    const events = ['wheel', 'touchstart', 'keydown']
    const stop = unveil => {
      if (done) return
      done = true
      restoring.current = false
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      window.clearTimeout(hold)
      observer?.disconnect()
      events.forEach(type => window.removeEventListener(type, interact))
      if (unveil) { window.clearTimeout(markTimer); veil?.classList.remove('is-active', 'is-leaving', 'has-mark') }
    }
    const reveal = (now = false) => {
      if (revealed || done) return
      const wait = markShownAt ? minShow - (performance.now() - markShownAt) : 0 // sem pergaminho: revela já
      if (!now && wait > 0) { window.clearTimeout(hold); hold = window.setTimeout(() => reveal(true), wait); return }
      revealed = true
      apply()
      uncover(veil)
      if (restore) timer = window.setTimeout(() => stop(false), SETTLE_AFTER)
      else stop(false)
    }
    // o leitor rolou, tocou ou teclou: revela imediatamente e deixa de reposicionar
    function interact() { if (!revealed) reveal(true); stop(false) }
    session.current = { stop }
    restoring.current = restore
    if (veiled) cover(veil)
    observer?.observe(document.body)
    events.forEach(type => window.addEventListener(type, interact, { passive: true }))
    apply()
    if (!veiled) { timer = window.setTimeout(() => stop(false), 3500); return }
    let stable = 0
    let lastHeight = -1
    const tick = () => {
      const height = document.documentElement.scrollHeight
      const busy = requestsInFlight() > 0 || Boolean(document.querySelector('main[aria-busy="true"]'))
      stable = !busy && height === lastHeight ? stable + 1 : 0
      lastHeight = height
      if (stable >= STABLE_FRAMES || performance.now() - started > MAX_WAIT) reveal()
      else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }, [pathname, search, key]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={veilRef} className="page-veil" aria-hidden="true"><ScrollMark /></div>
}

export function ReadingProgress() {
  const { pathname } = useLocation()
  const [progress, setProgress] = useState(0)
  const isArticle = pathname.startsWith('/artigos/')

  useEffect(() => {
    if (!isArticle) return undefined
    const update = () => {
      const height = document.documentElement.scrollHeight - window.innerHeight
      setProgress(height > 0 ? Math.min(100, (window.scrollY / height) * 100) : 0)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => { window.removeEventListener('scroll', update); window.removeEventListener('resize', update) }
  }, [isArticle, pathname])

  return isArticle ? <div className="reading-progress" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div> : null
}

export function AppShell({ children }) {
  return <><a className="skip-link" href="#conteudo">Pular para o conteúdo</a><ScrollManager /><ReadingProgress /><Header />{children}<Footer /><CookieConsent /><AnalyticsTracker /></>
}
