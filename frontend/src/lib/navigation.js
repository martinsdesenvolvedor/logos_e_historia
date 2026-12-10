import { BookA, BookMarked, BookOpen, Bookmark, CalendarDays, Compass, FileText, Folders, History, House, Info, Landmark, Layers, LayoutDashboard, Library, Mail, Megaphone, MessageCircle, Scale, ScrollText, Settings, ShieldCheck, UserRound, Users } from 'lucide-react'

/**
 * Configuração única da navegação (navbar desktop, menu mobile e rodapé).
 * Campos: label, icon, to (rota; pode ter #âncora), end, children, description,
 * soon (módulo ainda não disponível: exibido como "Em breve", sem link),
 * auth (exige sessão: a própria rota redireciona ao login), admin (só com autorização administrativa).
 * Ao concluir um módulo, troque `soon: true` por `to: '/rota'`.
 */
export const MAIN_NAV = [
  { key: 'inicio', label: 'Início', icon: House, to: '/', end: true },
  { key: 'biblioteca', label: 'Biblioteca', icon: Library, children: [
    { label: 'Todos os artigos', icon: BookOpen, to: '/artigos', description: 'Explore nossa biblioteca de publicações.' },
    { label: 'Categorias', icon: Folders, to: '/categorias', description: 'Áreas de conhecimento.' },
    { label: 'Temas', icon: Layers, to: '/temas', description: 'Coleções temáticas de estudos.' },
    { label: 'Meus artigos salvos', icon: Bookmark, to: '/minha-conta/artigos-salvos', auth: true, description: 'Sua biblioteca pessoal.' },
    { label: 'Documentos históricos', icon: ScrollText, to: '/documentos', description: 'Fontes primárias comentadas.' },
    { label: 'Bibliografia', icon: BookMarked, to: '/bibliografia', description: 'Obras de referência indicadas.' },
  ] },
  { key: 'enciclopedia', label: 'Enciclopédia', icon: Landmark, children: [
    { label: 'Personagens históricos', icon: Users, to: '/personagens', description: 'Vida, pensamento e legado.' },
    { label: 'Eventos históricos', icon: CalendarDays, to: '/eventos', description: 'Acontecimentos que marcaram os séculos.' },
    { label: 'Linha do tempo', icon: History, to: '/linha-do-tempo', description: 'Explore a história cronologicamente.' },
    { label: 'Glossário', icon: BookA, to: '/glossario', description: 'Conceitos teológicos e históricos.' },
  ] },
  { key: 'sobre', label: 'Sobre', icon: Info, children: [
    { label: 'Sobre o projeto', icon: Compass, to: '/sobre', description: 'Nossa missão e propósito.' },
    { label: 'Política editorial', icon: FileText, to: '/politica-editorial', description: 'Metodologia e compromisso com as fontes.' },
    { label: 'Sobre o autor', icon: UserRound, to: '/autor', description: 'Formação e trajetória.' },
  ] },
  { key: 'contato', label: 'Contato', icon: Mail, to: '/contato' },
]

/** Área do leitor (dropdown Minha conta e menu mobile). */
export const ACCOUNT_NAV = [
  { label: 'Meu perfil', icon: UserRound, soon: true },
  { label: 'Meus artigos salvos', icon: Bookmark, to: '/minha-conta/artigos-salvos' },
  { label: 'Histórico de leitura', icon: History, soon: true },
  { label: 'Meus comentários', icon: MessageCircle, soon: true },
  { label: 'Configurações da conta', icon: Settings, soon: true },
]
export const ADMIN_LINK = { label: 'Painel administrativo', icon: LayoutDashboard, to: '/painel-admin', admin: true }

/** Rodapé. "Diretrizes editoriais" equivale à Política editorial e não é duplicado. */
export const FOOTER_NAV = [
  { title: 'Explorar', items: [
    { label: 'Biblioteca', icon: Library, to: '/artigos' },
    { label: 'Categorias', icon: Folders, to: '/categorias' },
    { label: 'Temas', icon: Layers, to: '/temas' },
    { label: 'Bibliografia', icon: BookMarked, to: '/bibliografia' },
    { label: 'Documentos históricos', icon: ScrollText, to: '/documentos' },
    { label: 'Personagens históricos', icon: Users, to: '/personagens' },
    { label: 'Eventos históricos', icon: CalendarDays, to: '/eventos' },
    { label: 'Linha do tempo', icon: History, to: '/linha-do-tempo' },
    { label: 'Glossário', icon: BookA, to: '/glossario' },
    { label: 'Meus artigos salvos', icon: Bookmark, to: '/minha-conta/artigos-salvos', auth: true },
  ] },
  { title: 'Institucional', items: [
    { label: 'Sobre o projeto', icon: Compass, to: '/sobre' },
    { label: 'Política editorial', icon: FileText, to: '/politica-editorial' },
    { label: 'Sobre o autor', icon: UserRound, to: '/autor' },
    { label: 'Contato', icon: Mail, to: '/contato' },
  ] },
  { title: 'Transparência', items: [
    { label: 'Termos de uso', icon: Scale, to: '/termos' },
    { label: 'Privacidade e cookies', icon: ShieldCheck, to: '/privacidade' },
    { label: 'Publicidade', icon: Megaphone, soon: true },
  ] },
]

/** Visibilidade comum a todas as versões: itens administrativos só com autorização efetiva. */
export const visibleFor = (items, user) => items.filter(item => !item.admin || Boolean(user?.can_access_admin))

const split = to => { const [path, hash = ''] = to.split('#'); return [path, hash ? `#${hash}` : ''] }

/** Rota ativa; itens com âncora só ficam ativos com a mesma âncora, e o irmão sem âncora deixa de ficar. */
export function isItemActive(item, location, siblings = []) {
  if (!item.to) return false
  const [path, hash] = split(item.to)
  const pathMatch = item.end || path === '/' ? location.pathname === path : location.pathname === path || location.pathname.startsWith(`${path}/`)
  if (!pathMatch) return false
  if (hash) return location.hash === hash
  return !siblings.some(other => other !== item && other.to && split(other.to)[0] === path && split(other.to)[1] && split(other.to)[1] === location.hash)
}

export const isGroupActive = (group, location) => group.children.some(child => isItemActive(child, location, group.children))
