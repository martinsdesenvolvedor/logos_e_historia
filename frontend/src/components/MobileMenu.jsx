import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import { hereAsReturn } from '../lib/returnTo'
import { ChevronDown, ChevronRight, LogIn, LogOut, UserPlus, UserRound } from 'lucide-react'
import { SearchCombobox } from './SiteSearch'
import { ACCOUNT_NAV, ADMIN_LINK, MAIN_NAV, isGroupActive, isItemActive, visibleFor } from '../lib/navigation'

const ICON = { size: 18, strokeWidth: 1.8, 'aria-hidden': true }

/** Botão de dois traços dourados que se transforma em X. */
export function MenuToggle({ open, className = '', ...props }) {
  return (
    <button type="button" className={`menu-toggle${open ? ' is-open' : ''} ${className}`} aria-label={open ? 'Fechar menu' : 'Abrir menu'} aria-expanded={open} {...props}>
      <span aria-hidden="true" /><span aria-hidden="true" />
    </button>
  )
}

/** Item de submenu: link real ou indicador "Em breve" (sem navegação). */
export function NavItem({ item, active, onNavigate, chevron = false, className = '' }) {
  const Icon = item.icon
  if (item.soon) return <span className={`mnav-soon ${className}`} aria-disabled="true"><Icon size={16} strokeWidth={1.8} aria-hidden="true" />{item.label}<em>Em breve</em></span>
  return <Link to={item.to} onClick={onNavigate} className={`${active ? 'active' : ''} ${className}`} aria-current={active ? 'page' : undefined}><Icon size={16} strokeWidth={1.8} aria-hidden="true" />{item.label}{chevron && <ChevronRight className="mnav-go" size={15} aria-hidden="true" />}</Link>
}

function NavGroup({ item, location, onNavigate }) {
  const id = useId()
  const active = isGroupActive(item, location)
  const [open, setOpen] = useState(active)
  const Icon = item.icon
  return (
    <li className={`mnav-group${open ? ' is-open' : ''}${active ? ' has-active' : ''}`}>
      <button type="button" className="mnav-link" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
        <Icon {...ICON} /><span>{item.label}</span><ChevronDown className="mnav-chevron" size={17} aria-hidden="true" />
      </button>
      <ul id={id} className="mnav-sub" hidden={!open}>
        {item.children.map(child => <li key={child.label}><NavItem item={child} active={isItemActive(child, location, item.children)} onNavigate={onNavigate} /></li>)}
      </ul>
    </li>
  )
}

export function MobileMenu({ open, onClose, user, logout, Logo, returnFocusRef }) {
  const panelRef = useRef(null)
  const closeRef = useRef(null)
  const location = useLocation()
  const [accountOpen, setAccountOpen] = useState(true)

  useEffect(() => {
    if (!open) return undefined
    const toggle = returnFocusRef?.current
    closeRef.current?.focus()
    const onKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); return }
      if (event.key !== 'Tab' || !panelRef.current) return
      const items = [...panelRef.current.querySelectorAll('a[href],button:not([disabled]),input,[tabindex]:not([tabindex="-1"])')].filter(el => !el.closest('[hidden]'))
      const first = items[0], last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); toggle?.focus({ preventScroll: true }) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const signOut = async () => { onClose(); try { await logout() } catch { /* sessão local já encerrada */ } }
  const name = (user?.name || '').trim()
  const admin = visibleFor([ADMIN_LINK], user)

  return createPortal(
    <div className={`mnav${open ? ' is-open' : ''}`} aria-hidden={!open} inert={open ? undefined : ''}>
      <div className="mnav-backdrop" onClick={onClose} />
      <aside ref={panelRef} id="mobile-navigation" className="mnav-panel" role="dialog" aria-modal="true" aria-label="Menu de navegação">
        <div className="mnav-head"><Logo /><MenuToggle ref={closeRef} open onClick={onClose} /></div>
        <div className="mnav-body">
          <SearchCombobox className="mnav-combo" inputId="mnav-q" placeholder="Pesquisar no portal…" onDone={onClose} />
          <nav aria-label="Navegação principal">
            <p className="mnav-label">Explorar portal</p>
            <ul className="mnav-list">
              {MAIN_NAV.map(item => {
                if (item.children) return <NavGroup key={item.key} item={item} location={location} onNavigate={onClose} />
                const active = isItemActive(item, location)
                return <li key={item.key}><Link className={`mnav-link${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} to={item.to} onClick={onClose}><item.icon {...ICON} /><span>{item.label}</span></Link></li>
              })}
            </ul>
          </nav>
          <section className="mnav-account" aria-label="Área do leitor">
            <p className="mnav-label">Área do leitor</p>
            {user ? <>
              <button type="button" className={`mnav-id${accountOpen ? ' is-open' : ''}`} aria-expanded={accountOpen} aria-controls="mnav-reader" onClick={() => setAccountOpen(value => !value)}>
                <span className="mnav-avatar" aria-hidden="true"><UserRound size={20} strokeWidth={1.8} /></span>
                <span className="mnav-id-text"><b>{name || 'Minha conta'}</b><small><i className="account-dot" aria-hidden="true" />Sessão ativa</small></span>
                <ChevronDown className="mnav-chevron" size={17} aria-hidden="true" />
              </button>
              <div id="mnav-reader" hidden={!accountOpen} className="mnav-reader">
                <ul className="mnav-plain">{ACCOUNT_NAV.map(item => <li key={item.label}><NavItem item={item} active={isItemActive(item, location)} onNavigate={onClose} chevron /></li>)}</ul>
                {admin.length > 0 && <ul className="mnav-plain mnav-admin">{admin.map(item => <li key={item.label}><NavItem item={item} onNavigate={onClose} chevron /></li>)}</ul>}
              </div>
              <button type="button" className="mnav-signout" onClick={signOut}><LogOut size={17} strokeWidth={1.8} aria-hidden="true" />Sair da conta</button>
            </> : <ul className="mnav-plain">
              <li><Link to="/entrar" state={{ from: hereAsReturn(location) }} onClick={onClose}><LogIn size={16} strokeWidth={1.8} aria-hidden="true" />Entrar<ChevronRight className="mnav-go" size={15} aria-hidden="true" /></Link></li>
              <li><Link to="/cadastro" state={{ from: hereAsReturn(location) }} onClick={onClose}><UserPlus size={16} strokeWidth={1.8} aria-hidden="true" />Criar conta<ChevronRight className="mnav-go" size={15} aria-hidden="true" /></Link></li>
            </ul>}
          </section>
        </div>
      </aside>
    </div>,
    document.body,
  )
}
