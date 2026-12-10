import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, Search, X } from 'lucide-react'
import { api, qs } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { Badge, Card, Failure, Field, Loading, Modal, Notice, PageHeader, fmtDateTime, useDebounced, useToast } from '../ui'

/** Configuração editorial da página inicial: publicação em destaque. */
export function HomeSettingsPage() {
  const { can } = useAdmin()
  const toast = useToast()
  const canEdit = can('articles.change_homesettings')
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [term, setTerm] = useState('')
  const search = useDebounced(term)
  const [options, setOptions] = useState([])
  const [busy, setBusy] = useState(false)

  const load = () => api.get('/home/').then(data => setState({ status: 'success', data, error: null }), error => setState({ status: 'error', data: null, error }))
  useEffect(() => { load() }, [])
  useEffect(() => {
    if (!canEdit) return undefined
    let active = true
    api.get(`/articles/${qs({ status: 'published', search: search.trim(), page_size: 10, ordering: '-published_at' })}`).then(data => { if (active) setOptions(data.results || data) }, () => { if (active) setOptions([]) })
    return () => { active = false }
  }, [search, canEdit])

  const save = async id => {
    setBusy(true)
    try { const data = await api.patch('/home/', { featured_article: id }); setState({ status: 'success', data, error: null }); toast(id ? 'Publicação em destaque atualizada.' : 'Destaque automático restabelecido.') } catch (error) { toast(error.message, 'error') } finally { setBusy(false) }
  }

  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <Failure error={state.error} onRetry={load} />
  const current = state.data.featured_detail
  return (
    <>
      <PageHeader title="Página inicial" subtitle="Escolha a publicação em destaque exibida logo após a Hero." actions={<a className="adm-btn adm-btn-ghost" href="/" target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" /> Ver página inicial</a>} />
      <Card title="Publicação em destaque">
        {current
          ? <p className="adm-site-current"><b>{current.title}</b><span>{current.theme} · artigo nº {current.article_number}</span>{current.status !== 'published' && <Badge tone="gold">Não publicado: a Home usa o destaque automático</Badge>}</p>
          : <Notice>Destaque automático: o artigo marcado como “em destaque” mais recente ou, na falta dele, o último publicado.</Notice>}
        <small className="adm-muted">Atualizado em {fmtDateTime(state.data.updated_at)}</small>
        {canEdit && <div className="adm-site-pick">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="home-pick">Pesquisar artigos publicados</label><input id="home-pick" className={term ? "has-clear" : ""} value={term} onChange={event => setTerm(event.target.value)} placeholder="Pesquisar artigos publicados" />{term && <button type="button" className="adm-clear" aria-label="Limpar pesquisa" onClick={() => setTerm('')}><X size={15} /></button>}</div>
          <ul className="adm-site-options">{options.map(item => <li key={item.id}><span><b>{item.title}</b><small>{item.theme_detail?.name || ''}</small></span><button type="button" className="adm-btn adm-btn-ghost" disabled={busy || current?.id === item.id} onClick={() => save(item.id)}>{current?.id === item.id ? 'Em destaque' : 'Destacar'}</button></li>)}{!options.length && <li className="adm-muted">Nenhum artigo publicado encontrado.</li>}</ul>
          {current && <button type="button" className="adm-btn adm-btn-ghost" disabled={busy} onClick={() => save(null)}>Voltar ao destaque automático</button>}
        </div>}
      </Card>
      <Card title="Módulos editoriais da página inicial">
        <Notice>Composição automática e determinística a partir dos artigos publicados; não há configuração manual persistida nesta versão.</Notice>
        <ul className="adm-muted">
          <li><b>Estudos selecionados</b> (carrossel, até 5): artigos publicados mais recentes, com capa primeiro, sem o destaque.</li>
          <li><b>Últimos artigos publicados</b> (até 4): ordem de publicação, sem repetir o destaque nem o carrossel.</li>
          <li><b>Mais lidos</b> (até 3): apenas visualizações reais; o bloco só aparece com pelo menos 3 artigos lidos.</li>
          <li><b>Novos na biblioteca</b>: só aparece quando há artigos ainda não exibidos acima.</li>
        </ul>
        <small className="adm-muted">Ativar, ordenar e dimensionar esses módulos manualmente exige novos campos e migração, pendentes de autorização.</small>
      </Card>
    </>
  )
}

export { AdPlacementsPage } from './AdPositionsPage'
