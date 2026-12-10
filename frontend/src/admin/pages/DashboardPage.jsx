import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Eye, FileText, FilePlus, FolderPlus, Folders, ImagePlus, Layers, MessageSquare, Plus, Send, Users, Mail, PenLine } from 'lucide-react'
import { api } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { Badge, Card, Empty, Failure, Loading, PageHeader, StatCard, fmtDateTime, fmtNumber, statusTone, STATUS_LABELS } from '../ui'

// Indicadores (somente os que o usuário pode ver) e seus atalhos para o módulo correspondente.
function statItems(d) {
  const list = []
  if (d.articles) {
    list.push({ key: 'pub', icon: FileText, label: 'Artigos publicados', value: fmtNumber(d.articles.published), hint: `${fmtNumber(d.articles.total)} no total`, to: '/painel-admin/artigos?status=published' })
    list.push({ key: 'draft', icon: PenLine, label: 'Rascunhos', value: fmtNumber(d.articles.drafts), hint: 'em preparo ou revisão', to: '/painel-admin/artigos?status=draft' })
    list.push({ key: 'views', icon: Eye, label: 'Visualizações', value: fmtNumber(d.articles.views), hint: 'ver os mais visualizados', to: '/painel-admin/artigos?ordering=-views' })
  }
  if (d.themes !== undefined) list.push({ key: 'themes', icon: Layers, label: 'Temas', value: fmtNumber(d.themes), hint: 'gerenciar temas', to: '/painel-admin/temas' })
  if (d.categories !== undefined) list.push({ key: 'cats', icon: Folders, label: 'Categorias', value: fmtNumber(d.categories), hint: 'gerenciar categorias', to: '/painel-admin/categorias' })
  if (d.users) list.push({ key: 'users', icon: Users, label: 'Usuários', value: fmtNumber(d.users.total), hint: `${fmtNumber(d.users.active)} ativos`, to: '/painel-admin/usuarios' })
  if (d.comments) list.push({ key: 'comments', icon: MessageSquare, label: 'Comentários pendentes', value: fmtNumber(d.comments.pending), hint: `${fmtNumber(d.comments.total)} no total`, to: '/painel-admin/comentarios?status=pending', accent: d.comments.pending > 0 })
  if (d.contacts) list.push({ key: 'contacts', icon: Mail, label: 'Mensagens não lidas', value: fmtNumber(d.contacts.unread), hint: `${fmtNumber(d.contacts.total)} recebidas`, to: '/painel-admin/contatos?read=false', accent: d.contacts.unread > 0 })
  if (d.newsletter !== undefined) list.push({ key: 'news', icon: Send, label: 'Inscritos na newsletter', value: fmtNumber(d.newsletter), hint: 'ver inscritos ativos', to: '/painel-admin/newsletter?active=true' })
  return list
}
// Colunas que deixam a última linha o mais completa possível (telas largas e médias).
const cols = n => (n <= 3 ? Math.max(1, n) : n % 3 === 0 ? 3 : n % 4 === 0 ? 4 : n === 5 ? 5 : n === 7 ? 4 : 3)
const colsMd = n => (n <= 2 ? Math.max(1, n) : n % 3 === 0 ? 3 : n % 2 === 0 ? 2 : 3)

export default function DashboardPage() {
  const { caps, can } = useAdmin()
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    let active = true
    setState({ status: 'loading', data: null, error: null })
    api.get('/dashboard/').then(data => active && setState({ status: 'success', data, error: null })).catch(error => active && setState({ status: 'error', data: null, error }))
    return () => { active = false }
  }, [nonce])
  const d = state.data
  const items = d ? statItems(d) : []
  const name = (caps?.name || '').trim().split(/\s+/)[0]

  return (
    <>
      <PageHeader title="Painel geral" subtitle={name ? `Olá, ${name}. Acompanhe e gerencie seu portal editorial.` : 'Acompanhe e gerencie seu portal editorial.'} actions={can('articles.add_article') && <Link className="adm-btn adm-btn-primary" to="/painel-admin/artigos/novo"><Plus size={16} aria-hidden="true" /> Novo artigo</Link>} />
      {state.status === 'loading' && <Loading />}
      {state.status === 'error' && <Failure error={state.error} onRetry={() => setNonce(v => v + 1)} />}
      {state.status === 'success' && (
        <div className="adm-dash">
          <div className="adm-stats" style={{ '--cols': cols(items.length), '--cols-md': colsMd(items.length) }}>
            {items.map(item => <StatCard key={item.key} {...item} />)}
          </div>
          <div className="adm-dash-grid">
            {d.recent_articles && (
              <Card title="Artigos recentes" actions={<Link className="adm-link" to="/painel-admin/artigos">Ver todos →</Link>}>
                {d.recent_articles.length === 0 ? <Empty title="Nenhum artigo ainda">Crie o primeiro artigo para vê-lo aqui.</Empty> : (
                  <ul className="adm-recent">
                    {d.recent_articles.map(article => (
                      <li key={article.id}>
                        <div><b>{article.title}</b><small>{article.theme} · artigo nº {article.article_number} · {fmtDateTime(article.updated_at)}</small></div>
                        <Badge tone={statusTone(article.status)}>{STATUS_LABELS[article.status]}</Badge>
                        {can('articles.change_article') && <Link className="adm-link" to={`/painel-admin/artigos/${article.id}/editar`}>Editar</Link>}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
            <Card title="Atalhos editoriais">
              <div className="adm-shortcuts">
                {can('articles.add_article') && <Link to="/painel-admin/artigos/novo"><FilePlus size={18} aria-hidden="true" /> Novo artigo</Link>}
                {can('articles.add_theme') && <Link to="/painel-admin/temas?novo=1"><Layers size={18} aria-hidden="true" /> Novo tema</Link>}
                {can('articles.add_category') && <Link to="/painel-admin/categorias?novo=1"><FolderPlus size={18} aria-hidden="true" /> Nova categoria</Link>}
                {can('articles.add_mediaasset') && <Link to="/painel-admin/midia"><ImagePlus size={18} aria-hidden="true" /> Enviar imagem</Link>}
                {can('articles.change_comment') && <Link to="/painel-admin/comentarios"><MessageSquare size={18} aria-hidden="true" /> Moderar comentários</Link>}
              </div>
            </Card>
          </div>
        </div>
      )}
    </>
  )
}
