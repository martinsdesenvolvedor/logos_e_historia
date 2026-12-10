import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, EyeOff, FilterX, Globe, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { api, AdminError } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { Badge, Card, ConfirmDialog, Empty, ListState, PageHeader, PAGE_SIZES, Pagination, STATUS_LABELS, fmtDate, fmtNumber, statusTone, useAdminList, useDebounced, useToast, useUrlFilters } from '../ui'

const DEFAULTS = { search: '', status: '', category: '', theme: '', ordering: '-updated_at' }
const ALLOWED = { status: ['published', 'draft', 'review'], ordering: ['-updated_at', '-published_at', 'title', '-views'] }

export default function ArticlesPage() {
  const { can, caps } = useAdmin()
  const toast = useToast()
  const [filters, setFilter, { setMany, clear }] = useUrlFilters(DEFAULTS, ALLOWED)
  const debounced = useDebounced(filters.search)
  const params = useMemo(() => ({ ...filters, search: debounced }), [filters, debounced])
  const list = useAdminList('/articles/', params, { sizes: PAGE_SIZES })
  const [categories, setCategories] = useState([])
  const [themes, setThemes] = useState([])
  const [action, setAction] = useState(null) // { type, article }
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (caps?.modules?.categories) api.get('/categories/').then(setCategories).catch(() => {})
    if (caps?.modules?.themes) api.get('/themes/?page_size=100').then(data => setThemes(data.results ?? data)).catch(() => {})
  }, [caps])
  // O tema pertence a uma categoria: com categoria escolhida, só os temas dela; tema incompatível é limpo.
  const themeOptions = filters.category ? themes.filter(theme => String(theme.category) === filters.category) : themes
  useEffect(() => {
    if (filters.theme && themes.length && !themeOptions.some(theme => String(theme.id) === filters.theme)) setFilter('theme', '')
  }, [themes, filters.category, filters.theme]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (key, value) => (key === 'category' ? setMany({ category: value, theme: '' }) : setFilter(key, value))
  const hasFilters = Boolean(filters.search || filters.status || filters.category || filters.theme || filters.ordering !== DEFAULTS.ordering)

  const run = async () => {
    const { type, article } = action
    setBusy(true)
    try {
      if (type === 'delete') { await api.del(`/articles/${article.id}/`); toast('Artigo excluído.') }
      if (type === 'publish') { await api.post(`/articles/${article.id}/publish/`); toast('Artigo publicado.') }
      if (type === 'unpublish') { await api.post(`/articles/${article.id}/unpublish/`); toast('Artigo despublicado. Ele voltou para rascunho.') }
      setAction(null)
      list.reload()
    } catch (error) {
      toast(error instanceof AdminError ? error.message : 'Não foi possível concluir a operação.', 'error')
      setAction(null)
    } finally { setBusy(false) }
  }

  const texts = {
    delete: { title: 'Excluir artigo', label: 'Excluir definitivamente', tone: 'danger', body: article => <>Excluir <b>{article.title}</b>? {article.comments_count > 0 ? `${article.comments_count} comentário(s) também serão removidos. ` : ''}Esta ação não pode ser desfeita.</> },
    publish: { title: 'Publicar artigo', label: 'Publicar', tone: 'primary', body: article => <>Publicar <b>{article.title}</b>? Ele ficará visível para todos os leitores.</> },
    unpublish: { title: 'Despublicar artigo', label: 'Despublicar', tone: 'danger', body: article => <>Despublicar <b>{article.title}</b>? Ele deixará de aparecer no site e voltará para rascunho.</> },
  }

  return (
    <>
      <PageHeader title="Artigos" subtitle="Crie, edite e publique os artigos do portal." actions={can('articles.add_article') && <Link className="adm-btn adm-btn-primary" to="/painel-admin/artigos/novo"><Plus size={16} aria-hidden="true" /> Novo artigo</Link>} />
      <Card>
        <div className="adm-filters">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="art-search">Pesquisar artigos</label><input id="art-search" className={filters.search ? 'has-clear' : ''} placeholder="Pesquisar por título, resumo ou palavra-chave" value={filters.search} onChange={event => set('search', event.target.value)} />{filters.search && <button type="button" className="adm-clear" title="Limpar pesquisa" aria-label="Limpar pesquisa" onClick={() => { set('search', ''); document.getElementById('art-search')?.focus() }}><X size={15} /></button>}</div>
          <select aria-label="Situação" value={filters.status} onChange={event => set('status', event.target.value)}><option value="">Todas as situações</option><option value="published">Publicados</option><option value="draft">Rascunhos</option><option value="review">Em revisão</option></select>
          {categories.length > 0 && <select aria-label="Categoria" value={filters.category} onChange={event => set('category', event.target.value)}><option value="">Todas as categorias</option>{categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
          {themes.length > 0 && <select aria-label="Tema" value={filters.theme} onChange={event => set('theme', event.target.value)}><option value="">Todos os temas</option>{themeOptions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
          <select aria-label="Ordenação" value={filters.ordering} onChange={event => set('ordering', event.target.value)}><option value="-updated_at">Alterados recentemente</option><option value="-published_at">Publicação mais recente</option><option value="title">Título (A–Z)</option><option value="-views">Mais visualizados</option></select>
          {hasFilters && <button type="button" className="adm-btn adm-btn-ghost adm-clear-filters" onClick={clear}><FilterX size={16} aria-hidden="true" /> Limpar filtros</button>}
        </div>
        <ListState list={list} empty={<Empty title={filters.category && !filters.search && !filters.status ? 'Nenhum artigo nesta categoria' : 'Nenhum artigo encontrado'}>{hasFilters ? (filters.category && !filters.search && !filters.status ? 'Esta categoria ainda não possui artigos. Escolha outra categoria ou limpe os filtros.' : 'Ajuste os filtros para ampliar a busca.') : 'Crie o primeiro artigo do portal.'}</Empty>}>
          <div className="adm-table-wrap">
            <table className={`adm-table ${list.status === 'refreshing' ? 'is-refreshing' : ''}`}>
              <thead><tr><th>Título</th><th>Tema</th><th>Nº</th><th>Situação</th><th>Publicação</th><th>Visualizações</th><th className="adm-th-actions">Ações</th></tr></thead>
              <tbody>
                {list.rows.map(article => (
                  <tr key={article.id}>
                    <td data-label="Título"><b>{article.title}</b><small>{article.theme_detail.category.name} · por {article.author}</small></td>
                    <td data-label="Tema">{article.theme_detail.name}</td>
                    <td data-label="Nº">{String(article.article_number).padStart(2, '0')}</td>
                    <td data-label="Situação"><Badge tone={statusTone(article.status)}>{STATUS_LABELS[article.status]}</Badge></td>
                    <td data-label="Publicação">{fmtDate(article.published_at)}</td>
                    <td data-label="Visualizações">{fmtNumber(article.views)}</td>
                    <td className="adm-actions-cell">
                      <div className="adm-actions">
                        {can('articles.change_article') ? <Link className="adm-act adm-act-edit" to={`/painel-admin/artigos/${article.id}/editar`} title="Editar artigo" aria-label={`Editar ${article.title}`}><Pencil size={16} /></Link> : <span className="adm-act-slot" />}
                        {article.public_url ? <a className="adm-act adm-act-view" href={article.public_url} target="_blank" rel="noopener noreferrer" title="Ver publicação no site" aria-label={`Ver ${article.title} no site`}><ExternalLink size={16} /></a> : <span className="adm-act-slot" />}
                        {can('articles.publish_article') ? (article.status === 'published'
                          ? <button className="adm-act adm-act-unpublish" title="Despublicar (volta para rascunho)" aria-label={`Despublicar ${article.title}`} onClick={() => setAction({ type: 'unpublish', article })}><EyeOff size={16} /></button>
                          : <button className="adm-act adm-act-publish" title="Publicar artigo" aria-label={`Publicar ${article.title}`} onClick={() => setAction({ type: 'publish', article })}><Globe size={16} /></button>) : <span className="adm-act-slot" />}
                        {can('articles.delete_article') ? <button className="adm-act adm-act-delete" title="Excluir artigo" aria-label={`Excluir ${article.title}`} onClick={() => setAction({ type: 'delete', article })}><Trash2 size={16} /></button> : <span className="adm-act-slot" />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {action && <ConfirmDialog title={texts[action.type].title} confirmLabel={texts[action.type].label} tone={texts[action.type].tone} busy={busy} onConfirm={run} onCancel={() => setAction(null)}>{texts[action.type].body(action.article)}</ConfirmDialog>}
    </>
  )
}
