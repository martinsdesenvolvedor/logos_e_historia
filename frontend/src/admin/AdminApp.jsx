import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ArrowUpRight, ScrollText, SearchCheck, BookA, BookMarked, CalendarRange, GitCommitVertical, Landmark, Milestone, Quote, ChevronDown, FileText, House, Megaphone, Folders, History, Images, Layers, LayoutDashboard, LogOut, Mail, Menu, MessageSquare, PanelLeftClose, PanelLeftOpen, Send, ShieldAlert, UserRound, Users, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { AdminSessionProvider, PasswordForm, useAdmin, useMenuBadges } from './AdminSession'
import { ToastProvider, UnsavedProvider, Loading, Failure, useLeaveGuard, useUnsaved } from './ui'
import './admin.css'

const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const SearchIndexPage = lazy(() => import('./pages/SearchIndexPage'))
const ArticlesPage = lazy(() => import('./pages/ArticlesPage'))
const ArticleEditorPage = lazy(() => import('./pages/ArticleEditorPage'))
const MediaPage = lazy(() => import('./pages/MediaPage'))
const CategoriesPage = lazy(() => import('./pages/TaxonomyPages').then(m => ({ default: m.CategoriesPage })))
const ThemesPage = lazy(() => import('./pages/TaxonomyPages').then(m => ({ default: m.ThemesPage })))
const CommentsPage = lazy(() => import('./pages/CommunityPages').then(m => ({ default: m.CommentsPage })))
const ContactsPage = lazy(() => import('./pages/CommunityPages').then(m => ({ default: m.ContactsPage })))
const NewsletterPage = lazy(() => import('./pages/CommunityPages').then(m => ({ default: m.NewsletterPage })))
const UsersPage = lazy(() => import('./pages/UsersPage'))
const AuditPage = lazy(() => import('./pages/AuditPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const HomeSettingsPage = lazy(() => import('./pages/SitePages').then(m => ({ default: m.HomeSettingsPage })))
const AdsPage = lazy(() => import('./pages/AdsPages').then(m => ({ default: m.AdsPage })))
const BooksPage = lazy(() => import('./pages/BooksPage'))
const PeopleAdminPage = lazy(() => import('./pages/EncyclopediaPages').then(m => ({ default: m.PeopleAdminPage })))
const PeriodsAreasPage = lazy(() => import('./pages/EncyclopediaPages').then(m => ({ default: m.PeriodsAreasPage })))
const ReferencesPage = lazy(() => import('./pages/EncyclopediaPages').then(m => ({ default: m.ReferencesPage })))
const PersonEditorPage = lazy(() => import('./pages/PersonEditorPage'))
const EventsAdminPage = lazy(() => import('./pages/EncyclopediaPages').then(m => ({ default: m.EventsAdminPage })))
const EventEditorPage = lazy(() => import('./pages/EventEditorPage'))
const GlossaryAdminPage = lazy(() => import('./pages/EncyclopediaPages').then(m => ({ default: m.GlossaryAdminPage })))
const GlossaryEditorPage = lazy(() => import('./pages/GlossaryEditorPage'))
const DocumentsAdminPage = lazy(() => import('./pages/EncyclopediaPages').then(m => ({ default: m.DocumentsAdminPage })))
const DocumentTypesPage = lazy(() => import('./pages/EncyclopediaPages').then(m => ({ default: m.DocumentTypesPage })))
const DocumentEditorPage = lazy(() => import('./pages/DocumentEditorPage'))
const TimelineAdminPage = lazy(() => import('./pages/EncyclopediaPages').then(m => ({ default: m.TimelineAdminPage })))

const NAV = [
  { group: null, items: [{ to: '/painel-admin', label: 'Painel geral', icon: LayoutDashboard, end: true }] },
  { group: 'Conteúdo', items: [
    { to: '/painel-admin/artigos', label: 'Artigos', icon: FileText, module: 'articles' },
    { to: '/painel-admin/categorias', label: 'Categorias', icon: Folders, module: 'categories' },
    { to: '/painel-admin/temas', label: 'Temas', icon: Layers, module: 'themes' },
    { to: '/painel-admin/bibliografia', label: 'Bibliografia', icon: BookMarked, module: 'books' },
    { to: '/painel-admin/midia', label: 'Biblioteca de mídia', icon: Images, module: 'media' },
  ] },
  { group: 'Enciclopédia', items: [
    { to: '/painel-admin/personagens', label: 'Personagens históricos', icon: Landmark, module: 'people' },
    { to: '/painel-admin/eventos', label: 'Eventos históricos', icon: Milestone, module: 'events' },
    { to: '/painel-admin/linha-do-tempo', label: 'Linha do tempo', icon: GitCommitVertical, module: 'timeline' },
    { to: '/painel-admin/glossario', label: 'Glossário', icon: BookA, module: 'glossary' },
    { to: '/painel-admin/documentos', label: 'Documentos históricos', icon: ScrollText, module: 'documents' },
    { to: '/painel-admin/periodos-areas', label: 'Períodos e áreas', icon: CalendarRange, module: 'periods' },
    { to: '/painel-admin/referencias', label: 'Referências acadêmicas', icon: Quote, module: 'references' },
  ] },
  { group: 'Comunidade', items: [
    { to: '/painel-admin/comentarios', label: 'Comentários', icon: MessageSquare, module: 'comments', badge: { module: 'comments', key: 'comments' }, badgeTo: '/painel-admin/comentarios?status=pending', noun: ['comentário aguardando moderação', 'comentários aguardando moderação'] },
    { to: '/painel-admin/usuarios', label: 'Usuários', icon: Users, module: 'users' },
    { to: '/painel-admin/contatos', label: 'Contatos', icon: Mail, module: 'contacts', badge: { module: 'contacts', key: 'contacts' }, badgeTo: '/painel-admin/contatos?read=false', noun: ['mensagem não lida', 'mensagens não lidas'] },
    { to: '/painel-admin/newsletter', label: 'Newsletter', icon: Send, module: 'newsletter' },
  ] },
  { group: 'Site', items: [
    { to: '/painel-admin/pagina-inicial', label: 'Página inicial', icon: House, module: 'home' },
    { to: '/painel-admin/publicidade', label: 'Publicidade', icon: Megaphone, module: 'ads' },
  ] },
  { group: 'Sistema', items: [{ to: '/painel-admin/historico', label: 'Histórico', icon: History, module: 'audit' }, { to: '/painel-admin/pesquisa', label: 'Pesquisa integrada', icon: SearchCheck, module: 'search' }] },
]

const CRUMBS = { artigos: 'Artigos', novo: 'Novo artigo', editar: 'Editar', categorias: 'Categorias', temas: 'Temas', midia: 'Biblioteca de mídia', comentarios: 'Comentários', usuarios: 'Usuários', contatos: 'Contatos', newsletter: 'Newsletter', historico: 'Histórico', perfil: 'Meu perfil', personagens: 'Personagens históricos', eventos: 'Eventos históricos', 'linha-do-tempo': 'Linha do tempo', glossario: 'Glossário', documentos: 'Documentos históricos', tipos: 'Tipos de documento', 'periodos-areas': 'Períodos e áreas', referencias: 'Referências acadêmicas', pesquisa: 'Pesquisa integrada' }

function Breadcrumbs() {
  const { pathname } = useLocation()
  const guard = useLeaveGuard()
  const parts = pathname.replace('/painel-admin', '').split('/').filter(Boolean).filter(part => !/^\d+$/.test(part))
  return (
    <nav className="adm-crumbs" aria-label="Navegação estrutural">
      <Link to="/painel-admin" onClick={guard}>Administração</Link>
      {parts.length === 0 ? <><span>/</span><b>Painel geral</b></> : parts.map((part, index) => <span key={part + index}>/ {index === parts.length - 1 ? <b>{(part === 'novo' && parts[0] === 'personagens' ? 'Novo personagem' : part === 'novo' && parts[0] === 'eventos' ? 'Novo evento' : part === 'novo' && parts[0] === 'glossario' ? 'Novo termo' : CRUMBS[part]) || part}</b> : <Link to={`/painel-admin/${parts.slice(0, index + 1).join('/')}`} onClick={guard}>{CRUMBS[part] || part}</Link>}</span>)}
    </nav>
  )
}

function Shell() {
  const { user, logout } = useAuth()
  const { caps, endSession } = useAdmin()
  const badges = useMenuBadges(Boolean(caps?.modules?.comments || caps?.modules?.contacts))
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const guard = useLeaveGuard()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('logos-admin-collapsed') === '1')
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState(false)
  useEffect(() => { setDrawer(false); setMenu(false) }, [pathname])
  useEffect(() => { localStorage.setItem('logos-admin-collapsed', collapsed ? '1' : '0') }, [collapsed])
  useEffect(() => {
    if (!menu) return undefined
    const close = event => { if (!event.target.closest?.('.adm-usermenu')) setMenu(false) }
    const esc = event => { if (event.key === 'Escape') setMenu(false) }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [menu])
  const name = (caps?.name || user?.name || '').trim()
  const initial = name ? name.charAt(0).toLocaleUpperCase('pt-BR') : ''
  const roleLabel = caps?.is_superuser ? 'Administrador' : caps?.groups?.length ? caps.groups.join(' · ') : 'Equipe'
  const visible = NAV.map(section => ({ ...section, items: section.items.filter(item => !item.module || caps?.modules?.[item.module]) })).filter(section => section.items.length)
  const exitPanel = async event => { if (!window.confirm('Encerrar a autorização administrativa e sair do painel?')) return; guard(event); await endSession(); navigate('/') }

  return (
    <div className={`adm-root ${collapsed ? 'is-collapsed' : ''} ${drawer ? 'is-drawer' : ''}`}>
      <aside className="adm-sidebar" aria-label="Menu administrativo">
        <div className="adm-brand"><img src="/logo.png" alt="" width="40" height="40" /><span><b>LÓGOS & HISTÓRIA</b><small>ADMINISTRAÇÃO</small></span></div>
        <nav>
          {visible.map(section => (
            <div className="adm-nav-group" key={section.group || 'main'}>
              {section.group && <small>{section.group}</small>}
              {section.items.map(({ to, label, icon: Icon, end, badge, badgeTo, noun }) => {
                const count = badge && caps?.modules?.[badge.module] ? badges[badge.key] : 0
                const shown = count > 99 ? '99+' : count
                return <NavLink key={to} to={count > 0 && badgeTo ? badgeTo : to} end={end} onClick={guard} title={collapsed ? label : undefined} aria-label={count > 0 ? `${label}: ${count} ${count === 1 ? noun[0] : noun[1]}` : undefined}><span className="adm-nav-ico"><Icon size={18} aria-hidden="true" />{count > 0 && <em className="adm-count adm-count-dot" aria-hidden="true">{shown}</em>}</span><span className="adm-nav-label">{label}</span>{count > 0 && <em className="adm-count adm-count-full" aria-hidden="true">{shown}</em>}</NavLink>
              })}
            </div>
          ))}
        </nav>
        <div className="adm-sidebar-foot">
          <Link to="/" className="adm-back" onClick={guard}><ArrowUpRight size={16} aria-hidden="true" /><span>Voltar ao site</span></Link>
          <button className="adm-collapse" onClick={() => setCollapsed(value => !value)} aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}>{collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}<span>Recolher menu</span></button>
        </div>
      </aside>
      {drawer && <button className="adm-scrim" aria-label="Fechar menu" onClick={() => setDrawer(false)} />}
      <div className="adm-main">
        <header className="adm-topbar">
          <button className="adm-icon-btn adm-burger" onClick={() => setDrawer(value => !value)} aria-label={drawer ? 'Fechar menu' : 'Abrir menu'} aria-expanded={drawer}>{drawer ? <X size={20} /> : <Menu size={20} />}</button>
          <Breadcrumbs />
          <div className="adm-usermenu">
            <button className="adm-user" onClick={() => setMenu(value => !value)} aria-haspopup="menu" aria-expanded={menu}>
              <span className="adm-avatar" aria-hidden="true">{initial || <UserRound size={16} />}</span>
              <span className="adm-user-text"><b>{name ? `Olá, ${name}!` : 'Minha conta'}</b><small><i className="adm-dot" aria-hidden="true" /><span className="sr-only">Sessão ativa. Perfil: </span>{roleLabel}</small></span>
              <ChevronDown size={15} aria-hidden="true" />
            </button>
            {menu && (
              <div className="adm-dropdown" role="menu">
                <Link role="menuitem" to="/painel-admin/perfil" onClick={guard}><UserRound size={15} /> Meu perfil</Link>
                <Link role="menuitem" to="/" onClick={guard}><ArrowUpRight size={15} /> Voltar ao site</Link>
                <button role="menuitem" onClick={exitPanel}><ShieldAlert size={15} /> Encerrar autorização do painel</button>
                <button role="menuitem" onClick={async event => { guard(event); await endSession(); await logout(); navigate('/') }}><LogOut size={15} /> Sair da conta</button>
              </div>
            )}
          </div>
        </header>
        <main className="adm-content" id="conteudo-admin" tabIndex="-1">
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route index element={<DashboardPage />} />
              <Route path="artigos" element={<ArticlesPage />} />
              <Route path="artigos/novo" element={<ArticleEditorPage key="novo" />} />
              <Route path="artigos/:id/editar" element={<ArticleEditorPage />} />
              <Route path="categorias" element={<CategoriesPage />} />
              <Route path="temas" element={<ThemesPage />} />
              <Route path="bibliografia" element={<BooksPage />} />
              <Route path="personagens" element={<PeopleAdminPage />} />
              <Route path="personagens/novo" element={<PersonEditorPage key="novo" />} />
              <Route path="personagens/:id/editar" element={<PersonEditorPage />} />
              <Route path="eventos" element={<EventsAdminPage />} />
              <Route path="eventos/novo" element={<EventEditorPage key="novo" />} />
              <Route path="eventos/:id/editar" element={<EventEditorPage />} />
              <Route path="glossario" element={<GlossaryAdminPage />} />
              <Route path="glossario/novo" element={<GlossaryEditorPage key="novo" />} />
              <Route path="glossario/:id/editar" element={<GlossaryEditorPage />} />
              <Route path="pesquisa" element={<SearchIndexPage />} />
              <Route path="documentos" element={<DocumentsAdminPage />} />
              <Route path="documentos/tipos" element={<DocumentTypesPage />} />
              <Route path="documentos/novo" element={<DocumentEditorPage key="novo" />} />
              <Route path="documentos/:id/editar" element={<DocumentEditorPage />} />
              <Route path="linha-do-tempo" element={<TimelineAdminPage />} />
              <Route path="periodos-areas" element={<PeriodsAreasPage />} />
              <Route path="referencias" element={<ReferencesPage />} />
              <Route path="midia" element={<MediaPage />} />
              <Route path="comentarios" element={<CommentsPage />} />
              <Route path="usuarios" element={<UsersPage />} />
              <Route path="contatos" element={<ContactsPage />} />
              <Route path="newsletter" element={<NewsletterPage />} />
              <Route path="historico" element={<AuditPage />} />
              <Route path="perfil" element={<ProfilePage />} />
              <Route path="pagina-inicial" element={<HomeSettingsPage />} />
              <Route path="publicidade" element={<AdsPage />} />
              <Route path="*" element={<Navigate to="/painel-admin" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  )
}

function Gate() {
  const { status, unlock } = useAdmin()
  const location = useLocation()
  const { setUnsaved } = useUnsaved()
  useEffect(() => { setUnsaved(false) }, [location.pathname, setUnsaved])
  if (status === 'checking') return <div className="adm-fullpage"><Loading label="Verificando acesso…" /></div>
  if (status === 'anonymous') return <Navigate to="/entrar" replace state={{ from: location.pathname + location.search }} />
  if (status === 'forbidden') {
    return <div className="adm-fullpage"><div className="adm-lock-card"><span className="adm-lock-icon"><ShieldAlert size={22} /></span><h2>Acesso restrito</h2><p>Sua conta não tem autorização para acessar o painel administrativo.</p><Link className="adm-btn adm-btn-primary" to="/">Voltar ao site</Link></div></div>
  }
  if (status === 'error') return <div className="adm-fullpage"><Failure error={{ message: 'Não foi possível verificar o acesso.' }} onRetry={() => window.location.reload()} /></div>
  if (status === 'needs-password') {
    return (
      <div className="adm-fullpage"><div className="adm-lock-card">
        <PasswordForm title="Confirme sua senha" description="Para entrar no painel administrativo, confirme a senha da sua conta. Sua sessão no site continua ativa." onSubmit={unlock} cancel={<Link className="adm-btn adm-btn-ghost" to="/">Voltar ao site</Link>} />
      </div></div>
    )
  }
  return <Shell />
}

function UpdateNotice() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const on = () => setShow(true)
    window.addEventListener('logos:update-available', on)
    return () => window.removeEventListener('logos:update-available', on)
  }, [])
  if (!show) return null
  return (
    <div className="adm-update" role="status">
      <span>Uma nova versão do painel foi publicada. <b>Salve seu trabalho</b> e atualize a página para abrir outras telas. Nada foi recarregado automaticamente.</span>
      <button className="adm-btn adm-btn-ghost" onClick={() => window.location.reload()}>Atualizar agora</button>
      <button className="adm-btn adm-btn-ghost" onClick={() => setShow(false)}>Depois</button>
    </div>
  )
}

export default function AdminApp() {
  useDocumentMeta({ title: 'Administração', description: 'Painel administrativo do Logos & História.' })
  useEffect(() => {
    const robots = document.createElement('meta'); robots.name = 'robots'; robots.content = 'noindex,nofollow'
    document.head.appendChild(robots)
    return () => robots.remove()
  }, [])
  return (
    <div className="adm-theme">
      <ToastProvider>
        <UnsavedProvider>
          <AdminSessionProvider><Gate /><UpdateNotice /></AdminSessionProvider>
        </UnsavedProvider>
      </ToastProvider>
    </div>
  )
}
