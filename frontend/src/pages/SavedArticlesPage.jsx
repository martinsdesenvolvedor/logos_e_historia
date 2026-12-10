import { useEffect, useMemo, useState } from 'react'
import { adsUrl } from '../lib/adApi'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { ArrowRight, Bookmark, BookmarkCheck, ChevronDown, Clock, FilterX, Search, X } from 'lucide-react'
import { del, post } from '../api'
import { useAuth } from '../context/AuthContext'
import { useResource } from '../hooks/useResource'
import { useDebounced } from '../hooks/useDebounced'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { ErrorBlock, LoadingBlock } from '../components/DataState'
import { Pager } from '../components/Pager'
import { readPage } from '../lib/pagination'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { AdSlot, ArticleCard, SideRails, gridMark, withGridAds } from '../components/Editorial'
import { useAdPlan } from '../hooks/useAdPlan'
import { gridCols, layoutGrid } from '../lib/adPolicy'
import { liveParam, withChanges } from '../lib/pagination'

const PAGE_SIZE = 12
const NO_ADS = []
// Publicidade só com espaços reservados (sem segmentação: nada dos favoritos ou do leitor é usado).
const SAVED_RAILS = [{ left: 'global-left', right: 'global-right' }, { left: 'saved-rail-mid-left', right: 'saved-rail-mid-right', mark: gridMark('.saved-grid', 6, true) }]
const ORDERS = [['recentes', 'Salvos recentemente'], ['antigos', 'Salvos há mais tempo'], ['titulo', 'Título (A–Z)']]
const pad = value => String(value).padStart(2, '0')

/** Card da biblioteca pessoal: mesmas classes dos cards públicos, com capa WebP (srcset) ou o fallback editorial. */
function SavedCard({ item, onRemove, busy }) {
  const article = item.article
  return <ArticleCard article={article} action={<button type="button" className="acard-save is-on" onClick={() => onRemove(item)} disabled={busy} aria-label={`Remover ${article.title} dos artigos salvos`} title="Remover dos salvos"><BookmarkCheck size={16} aria-hidden="true" /></button>} />
}

export default function SavedArticlesPage() {
  const { user, loading } = useAuth()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') || ''
  const category = params.get('categoria') || ''
  const theme = params.get('tema') || ''
  const order = ORDERS.some(([key]) => key === params.get('ordem')) ? params.get('ordem') : 'recentes'
  const page = readPage(params.get('pagina'))
  const [term, setTerm] = useState(q)
  const [notice, setNotice] = useState(null) // { text, undo?, error? }
  const [busyId, setBusyId] = useState(null)
  useDocumentMeta({ title: 'Meus artigos salvos', description: 'Sua biblioteca pessoal de estudos no Logos & História.' })
  useEffect(() => { setTerm(current => (current.trim() === q ? current : q)) }, [q]) // Voltar/Avançar sem mexer no que está sendo digitado

  const query = new URLSearchParams()
  if (q) query.set('search', q)
  if (category) query.set('category', category)
  if (theme) query.set('theme', theme)
  if (order !== 'recentes') query.set('ordering', order)
  if (page > 1) query.set('page', page)
  const listRes = useResource(user ? `/saved-articles/?${query}` : null, { keepPrevious: true })
  const catsRes = useResource(user ? '/categories/' : null)
  const themesRes = useResource(user ? '/themes/' : null)
  const themeOptions = useMemo(() => (Array.isArray(themesRes.data) ? themesRes.data : []).filter(item => !category || item.category?.slug === category), [themesRes.data, category])

  // Atualiza a URL (filtros voltam à página 1; a paginação cria entrada no histórico).
  const update = (changes, { push = false } = {}) => {
    setParams(withChanges(changes), { replace: !push }) // sempre sobre a URL atual
  }
  useEffect(() => { // tema incompatível com a categoria escolhida é limpo
    if (theme && themesRes.status === 'success' && !themeOptions.some(item => item.slug === theme)) update({ tema: '' })
  }, [themesRes.status, category]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // página inexistente (ex.: após remover o último favorito dela) → página anterior
    if (listRes.status === 'error' && listRes.error?.status === 404 && page > 1) update({ pagina: page > 2 ? String(page - 1) : '' })
  }, [listRes.status]) // eslint-disable-line react-hooks/exhaustive-deps
  const debouncedTerm = useDebounced(term) // 600 ms; Enter e X aplicam na hora
  useEffect(() => { if (debouncedTerm.trim() !== liveParam('q')) update({ q: debouncedTerm.trim() }) }, [debouncedTerm]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!notice || notice.undo) return undefined; const t = window.setTimeout(() => setNotice(null), 4000); return () => window.clearTimeout(t) }, [notice])

  const adsRes = useResource(user ? adsUrl('saved') : null)
  const adsList = Array.isArray(adsRes.data) ? adsRes.data : NO_ADS
  // Quantidade real da página atual: nenhum ou poucos artigos (1–2), nenhuma publicidade; página completa, mais posições.
  const shown = listRes.data && (listRes.status === 'success' || listRes.status === 'refreshing') ? (listRes.data.results ?? []).length : 0
  const { plan, width } = useAdPlan(user ? adsList : NO_ADS, Object.fromEntries(['saved-01', 'saved-02', 'saved-03'].map(key => [key, shown])), { page: 'saved', units: shown })
  if (loading) return <main id="conteudo" tabIndex="-1" className="page shell"><LoadingBlock label="Carregando sua biblioteca…" /></main>
  if (!user) return <Navigate to="/entrar" replace state={{ from: location.pathname + location.search }} />

  const remove = async item => {
    setBusyId(item.id)
    try {
      const data = await del(`/articles/${item.article.slug}/save/`)
      if (data?.saved) throw new Error('not removed')
      setNotice({ text: `“${item.article.title}” foi removido dos salvos.`, undo: item.article.slug })
      listRes.retry()
    } catch { setNotice({ text: 'Não foi possível remover o artigo. Tente novamente.', error: true }) } finally { setBusyId(null) }
  }
  const undo = async slug => {
    try { await post(`/articles/${slug}/save/`); setNotice({ text: 'Artigo restaurado na sua biblioteca.' }); listRes.retry() } catch { setNotice({ text: 'Não foi possível desfazer. Salve o artigo novamente na página dele.', error: true }) }
  }

  const data = listRes.data
  const ready = Boolean(data) && (listRes.status === 'success' || listRes.status === 'refreshing')
  const items = data?.results ?? []
  const count = data?.count ?? 0
  const filtered = Boolean(q || category || theme)
  const hasFilters = filtered || order !== 'recentes'
  const gridAds = layoutGrid(items.length, [{ ad: plan['saved-02'], after: 3, kind: 'cell' }, { ad: plan['saved-01'], after: 6, kind: 'row' }], gridCols(width))
  return (
    <main id="conteudo" tabIndex="-1" className="page saved-page">
      <div className="shell ad-rails-host">
        {shown >= 3 && <SideRails ads={adsList} regions={SAVED_RAILS} page="saved" content={shown} />}
        <Breadcrumbs items={[{ label: 'Minha conta' }, { label: 'Meus artigos salvos', current: true }]} />
        <div className="saved-head"><span className="saved-icon" aria-hidden="true"><Bookmark /></span><div><h1>Meus artigos salvos</h1><p>Sua biblioteca pessoal de estudos.</p></div></div>
        <div className="saved-filters">
          <div className="saved-search"><Search size={17} aria-hidden="true" /><label className="sr-only" htmlFor="saved-q">Pesquisar artigos salvos</label><input id="saved-q" value={term} onChange={event => setTerm(event.target.value)} placeholder="Pesquisar por título, resumo ou palavra-chave" />{term && <button type="button" aria-label="Limpar pesquisa" title="Limpar pesquisa" onClick={() => { setTerm(''); update({ q: '' }) }}><X size={16} /></button>}</div>
          <div className="saved-selects">
            <label className="saved-select"><span className="sr-only">Categoria</span><select value={category} onChange={event => update({ categoria: event.target.value, tema: '' })}><option value="">Todas as categorias</option>{(Array.isArray(catsRes.data) ? catsRes.data : []).map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select><ChevronDown size={16} aria-hidden="true" /></label>
            <label className="saved-select"><span className="sr-only">Tema</span><select value={theme} onChange={event => update({ tema: event.target.value })}><option value="">Todos os temas</option>{themeOptions.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select><ChevronDown size={16} aria-hidden="true" /></label>
          </div>
        </div>
        <div className="saved-bar">
          <span aria-live="polite">{ready ? `${count} ${count === 1 ? 'artigo salvo' : 'artigos salvos'}${filtered ? (count === 1 ? ' encontrado' : ' encontrados') : ''}` : ' '}</span>
          <div>
            {hasFilters && <button type="button" className="saved-clear" onClick={() => { setTerm(''); setParams(new URLSearchParams(), { replace: true }) }}><FilterX size={15} aria-hidden="true" /> Limpar filtros</button>}
            <label className="saved-order"><span className="sr-only">Ordenação</span><select value={order} onChange={event => update({ ordem: event.target.value === 'recentes' ? '' : event.target.value })}>{ORDERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></label>
          </div>
        </div>
        {notice && <div className={`saved-notice ${notice.error ? 'is-error' : ''}`} role="status"><span>{notice.text}</span>{notice.undo && <button type="button" onClick={() => undo(notice.undo)}>Desfazer</button>}<button type="button" className="saved-notice-close" aria-label="Fechar aviso" onClick={() => setNotice(null)}><X size={14} /></button></div>}
        {listRes.status === 'loading' && !data && <LoadingBlock label="Carregando seus artigos salvos…" />}
        {listRes.status === 'error' && !(listRes.error?.status === 404 && page > 1) && <ErrorBlock onRetry={listRes.retry} title="Não foi possível carregar seus artigos salvos" />}
        {ready && count === 0 && !filtered && (
          <section className="saved-empty"><span aria-hidden="true"><Bookmark /></span><h2>Sua biblioteca pessoal começa aqui.</h2><p>Salve os artigos que deseja consultar novamente e organize seus estudos em um só lugar.</p><Link className="button" to="/artigos">Explorar biblioteca <ArrowRight size={16} aria-hidden="true" /></Link></section>
        )}
        {ready && count === 0 && filtered && (
          <section className="saved-empty is-filter"><h2>Nenhum artigo salvo corresponde aos filtros.</h2><p>Ajuste a pesquisa ou limpe os filtros para ver toda a sua biblioteca.</p><button type="button" className="button" onClick={() => { setTerm(''); setParams(new URLSearchParams(), { replace: true }) }}>Limpar filtros</button></section>
        )}
        {ready && items.length > 0 && <div className={`acard-grid saved-grid ${listRes.status === 'refreshing' ? 'is-refreshing' : ''}`} aria-busy={listRes.status === 'refreshing'}>{withGridAds(items, item => <SavedCard item={item} onRemove={remove} busy={busyId === item.id} />, gridAds)}</div>}
        {ready && <Pager page={page} count={count} pageSize={PAGE_SIZE} onPage={value => { update({ pagina: value > 1 ? String(value) : '' }, { push: true }); window.scrollTo({ top: 0, behavior: 'smooth' }) }} noun={['artigo salvo', 'artigos salvos']} label="Paginação dos artigos salvos" />}
        {ready && shown > 0 && <AdSlot ad={plan['saved-03']} className="ad-after-pager" />}
      </div>
    </main>
  )
}
