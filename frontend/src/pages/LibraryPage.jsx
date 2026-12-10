import { ArrowRight, ChevronDown, FilterX, Search, X } from 'lucide-react'
import { adsUrl } from '../lib/adApi'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Pager } from '../components/Pager'
import { liveParam, readPage, withChanges } from '../lib/pagination'
import { AdSlot, ArticleCard, CategoryTopic, EmptyState, SideRails, ThemeCard, gridMark, withGridAds } from '../components/Editorial'
import { useAdPlan } from '../hooks/useAdPlan'
import { DiscoveryBand, useEditorial } from '../components/EditorialModules'
import { gridCols, layoutGrid } from '../lib/adPolicy'
import { useDebounced } from '../hooks/useDebounced'
import { ErrorBlock, LoadingBlock } from '../components/DataState'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useResource } from '../hooks/useResource'
import { PageIntro } from '../components/PageIntro'

const PAGE_SIZE = 12

/** ?pagina na URL (entrada própria no histórico) e correção de página inexistente para a primeira. */
function usePageParam(searchParams, setSearchParams, resource, anchor) {
  const page = readPage(searchParams.get('pagina'))
  const setPage = value => {
    const next = new URLSearchParams(searchParams)
    value > 1 ? next.set('pagina', value) : next.delete('pagina')
    setSearchParams(next)
    document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  useEffect(() => {
    if (resource.status === 'error' && resource.error?.status === 404 && page > 1) {
      const next = new URLSearchParams(searchParams); next.delete('pagina'); setSearchParams(next, { replace: true })
    }
  }, [resource.status]) // eslint-disable-line react-hooks/exhaustive-deps
  return [page, setPage]
}

const THEME_ORDER = ['sequencia', 'Sequência do tema']
const ORDERS = [['recentes', 'Mais recentes'], ['antigos', 'Mais antigos'], ['lidos', 'Mais lidos'], ['az', 'Ordem alfabética (A–Z)'], ['za', 'Ordem alfabética (Z–A)']]

export function LibraryPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') || ''
  const category = searchParams.get('categoria') || ''
  const theme = searchParams.get('tema') || ''
  // Padrão por contexto: dentro de um tema, a sequência editorial (article_number); fora dele, mais recentes.
  const orders = theme ? [THEME_ORDER, ...ORDERS] : ORDERS
  const defaultOrder = theme ? 'sequencia' : 'recentes'
  const order = orders.some(([key]) => key === searchParams.get('ordem')) ? searchParams.get('ordem') : defaultOrder
  const [term, setTerm] = useState(query)
  const inputRef = useRef(null)

  useDocumentMeta({ title: 'Biblioteca de artigos', description: 'Pesquise artigos por título, tema ou categoria na biblioteca Logos & História.' })
  const params = new URLSearchParams({ ordem: order })
  if (query) params.set('search', query)
  if (category) params.set('theme__category__slug', category)
  if (theme) params.set('theme__slug', theme)
  const page = readPage(searchParams.get('pagina'))
  if (page > 1) params.set('page', page)
  const articlesRes = useResource(`/articles/?${params}`, { keepPrevious: true })
  const [, setPage] = usePageParam(searchParams, setSearchParams, articlesRes, 'resultados')
  const categoriesRes = useResource('/categories/')
  const themesRes = useResource(category ? `/themes/?categoria=${encodeURIComponent(category)}` : '/themes/')
  const themeOptions = Array.isArray(themesRes.data) ? themesRes.data : []
  const ads = usePageAds('library')
  const items = articlesRes.data?.results ?? []
  const count = articlesRes.data?.count ?? 0
  const loading = articlesRes.status === 'loading'
  const ready = articlesRes.status === 'success' || articlesRes.status === 'refreshing'
  // 12 artigos por página sempre preservados; anúncios entram entre eles conforme a política de densidade.
  const shown = ready ? items.length : 0
  const { plan, width } = useAdPlan(ads, Object.fromEntries(['library-01', 'library-02', 'library-03', 'library-04', 'library-05'].map(key => [key, shown])), { page: 'library', units: shown })
  const gridAds = layoutGrid(items.length, [
    { ad: plan['library-04'], after: 3, kind: 'cell' }, { ad: plan['library-01'], after: 6, kind: 'row' }, { ad: plan['library-05'], after: 9, kind: 'cell' },
  ], gridCols(width))

  const update = changes => { // pesquisa, filtros e ordenação voltam à primeira página
    setSearchParams(withChanges(changes), { replace: true }) // sempre sobre a URL atual
  }
  const debounced = useDebounced(term) // 600 ms; Enter e X aplicam na hora
  useEffect(() => { if (debounced.trim() !== liveParam('q')) update({ q: debounced.trim() }) }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTerm(current => (current.trim() === query ? current : query)) }, [query])
  useEffect(() => { // tema incompatível com a categoria escolhida é limpo
    if (theme && category && themesRes.status === 'success' && !themeOptions.some(item => item.slug === theme)) update({ tema: '', ...(order === 'sequencia' ? { ordem: '' } : {}) })
  }, [themesRes.status, category]) // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = Boolean(query || category || theme)
  const visible = new Set(items.map(item => item.slug))
  const readingBoxes = useReadingBoxes(!filtered, visible)
  const hasFilters = filtered || order !== defaultOrder
  const clearAll = () => { setTerm(''); setSearchParams(new URLSearchParams(), { replace: true }); inputRef.current?.focus() }

  return (
    <main id="conteudo" tabIndex="-1" className="page shell taxonomy-page library-page ad-rails-host">
      {ready && items.length > 0 && <SideRails ads={ads} regions={LIBRARY_RAILS} page="library" content={items.length} />}
      <PageIntro eyebrow="BIBLIOTECA" title="Biblioteca de artigos" lead="Encontre estudos por título, tema, categoria ou palavra-chave." crumbs={[{ label: 'Biblioteca de artigos', current: true }]} />
      <div className="saved-filters themes-filters">
        <form className="saved-search" role="search" onSubmit={event => { event.preventDefault(); update({ q: term.trim() }) }}><Search size={17} aria-hidden="true" /><label className="sr-only" htmlFor="library-search">Pesquisar artigos</label><input ref={inputRef} id="library-search" value={term} onChange={event => setTerm(event.target.value)} placeholder="Pesquisar por título, resumo ou palavra-chave" />{term && <button type="button" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); update({ q: '' }); inputRef.current?.focus() }}><X size={16} aria-hidden="true" /></button>}</form>
        <div className="saved-selects">
          <label className="saved-select"><span className="sr-only">Categoria</span><select value={category} onChange={event => update({ categoria: event.target.value, ...(order === 'sequencia' ? { ordem: '' } : {}) })}><option value="">Todas as categorias</option>{(Array.isArray(categoriesRes.data) ? categoriesRes.data : []).map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select><ChevronDown size={16} aria-hidden="true" /></label>
          <label className="saved-select"><span className="sr-only">Tema</span><select value={theme} onChange={event => update({ tema: event.target.value, ...(event.target.value || order === 'sequencia' ? { ordem: '' } : {}) })}><option value="">Todos os temas</option>{theme && !themeOptions.some(item => item.slug === theme) && <option value={theme}>{theme}</option>}{themeOptions.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select><ChevronDown size={16} aria-hidden="true" /></label>
        </div>
      </div>
      <div className="saved-bar">
        <span aria-live="polite">{ready ? `${count} ${count === 1 ? 'artigo' : 'artigos'} ${filtered ? (count === 1 ? 'encontrado' : 'encontrados') : (count === 1 ? 'disponível' : 'disponíveis')}` : ' '}</span>
        <div>
          {hasFilters && <button type="button" className="saved-clear" onClick={clearAll}><FilterX size={15} aria-hidden="true" /> Limpar filtros</button>}
          <label className="saved-order"><span className="sr-only">Ordenação</span><select value={order} onChange={event => update({ ordem: event.target.value === defaultOrder ? '' : event.target.value })}>{orders.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></label>
        </div>
      </div>
      {ready && items.length > 0 && <AdSlot ad={plan['library-03']} className="ad-after-filters" />}
      {loading && <LoadingBlock label="Carregando artigos…" />}
      {articlesRes.status === 'error' && <ErrorBlock onRetry={articlesRes.retry} title="Não foi possível carregar os artigos" />}
      <div id="resultados" className="results-anchor" />
      {ready && items.length > 0 && <div className={`acard-grid results-grid ${articlesRes.status === 'refreshing' ? 'is-refreshing' : ''}`} aria-live="polite" aria-busy={articlesRes.status === 'refreshing'}>{withGridAds(items, (article, index) => <ArticleCard article={article} index={index} />, gridAds)}</div>}
      {ready && <Pager page={page} count={count} pageSize={PAGE_SIZE} onPage={setPage} />}
      {ready && !items.length && <EmptyState title="Nenhum artigo encontrado">{filtered ? 'Experimente outro termo ou remova os filtros selecionados.' : null}</EmptyState>}
      {ready && items.length > 0 && <AdSlot ad={plan['library-02']} />}
      {ready && items.length > 0 && !filtered && <DiscoveryBand label="Descubra mais na biblioteca" boxes={[
        ...readingBoxes,
      ]} />}
    </main>
  )
}

/** Faixa editorial padrão (Biblioteca, Categorias e Temas): Últimos artigos publicados | Mais lidos, só com artigos reais e data de publicação. */
const realOnly = list => list.filter(item => !/PAG-TESTE/i.test(`${item.title} ${item.slug} ${item.theme?.name} ${item.theme?.category?.name}`)) // registros de teste de paginação ficam só na listagem
function useReadingBoxes(enabled, exclude) {
  const editorial = useEditorial(12, enabled)
  const recentRes = useResource(enabled ? '/articles/?page_size=100' : null) // o /editorial/ limita a 24 itens, que hoje são todos de teste
  const recent = realOnly(recentRes.data?.results || []).sort((x, y) => new Date(y.published_at) - new Date(x.published_at)).slice(0, 4)
  return [
    { title: 'Últimos artigos publicados', items: recent, date: true, link: '/artigos?ordem=recentes', linkLabel: 'Ordenar por mais recentes' },
    { title: 'Mais lidos', items: realOnly(editorial.mostRead).filter(item => !exclude?.has(item.slug)).slice(0, 4), numbered: true, date: true, link: '/artigos?ordem=lidos', linkLabel: 'Ordenar por mais lidos' },
  ]
}

/** Espaços publicitários ativos de uma página (vazio enquanto carrega ou se desativados). */
const NO_ADS = []
/** Laterais das listagens: topo (globais), parte intermediária (3ª fileira ou faixa entre fileiras) e parte inferior (4ª fileira). */
const listRails = (prefix, grid) => [
  { left: 'global-left', right: 'global-right' },
  { left: `${prefix}-rail-mid-left`, right: `${prefix}-rail-mid-right`, mark: gridMark(grid, 6, true) },
  { left: `${prefix}-rail-end-left`, right: `${prefix}-rail-end-right`, mark: gridMark(grid, 9) },
]
const LIBRARY_RAILS = listRails('library', '.results-grid')
const THEMES_RAILS = listRails('themes', '.tcard-grid')
function usePageAds(page) {
  const res = useResource(adsUrl(page))
  return Array.isArray(res.data) ? res.data : NO_ADS
}

const norm = value => (value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function CategoriesPage() {
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => { if (location.hash === '#temas') navigate('/temas', { replace: true }) }, [location.hash, navigate]) // links antigos
  const categoriesRes = useResource('/categories/')
  const ads = usePageAds('categories')
  const [params, setParams] = useSearchParams()
  const q = params.get('q') || ''
  const [term, setTerm] = useState(q)
  const inputRef = useRef(null)
  const debounced = useDebounced(term)
  const apply = value => { const next = new URLSearchParams(params); value ? next.set('q', value) : next.delete('q'); setParams(next, { replace: true }) }
  useEffect(() => { if (debounced.trim() !== q) apply(debounced.trim()) }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps
  const all = Array.isArray(categoriesRes.data) ? categoriesRes.data : []
  const found = q ? all.filter(item => norm(`${item.name} ${item.description}`).includes(norm(q))) : all
  const readingBoxes = useReadingBoxes(!q)
  const { plan, width } = useAdPlan(ads, { 'categories-01': found.length, 'categories-02': found.length, 'categories-03': found.length }, { page: 'categories', units: found.length })
  const gridAds = layoutGrid(found.length, [{ ad: plan['categories-03'], after: 4, kind: 'cell' }], gridCols(width, 4))
  useDocumentMeta({ title: 'Categorias', description: 'Explore as grandes áreas de conhecimento da biblioteca Logos & História.' })
  return (
    <main id="conteudo" tabIndex="-1" className="page shell taxonomy-page ad-rails-host">
      {found.length > 0 && <SideRails ads={ads} page="categories" content={found.length} />}
      <PageIntro eyebrow="ROTAS DE CONHECIMENTO" title="Categorias" lead="Explore as diferentes áreas de conhecimento da nossa biblioteca." crumbs={[{ label: 'Biblioteca', to: '/artigos' }, { label: 'Categorias', current: true }]} />
      <div className="saved-filters themes-filters">
        <form className="saved-search" role="search" onSubmit={event => { event.preventDefault(); apply(term.trim()) }}><Search size={17} aria-hidden="true" /><label className="sr-only" htmlFor="cats-q">Pesquisar categorias</label><input ref={inputRef} id="cats-q" value={term} onChange={event => setTerm(event.target.value)} placeholder="Pesquisar por nome ou descrição" />{term && <button type="button" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); apply(''); inputRef.current?.focus() }}><X size={16} aria-hidden="true" /></button>}</form>
      </div>
      {categoriesRes.status === 'success' && <div className="saved-bar"><span aria-live="polite">{found.length} {found.length === 1 ? 'categoria' : 'categorias'}{q ? (found.length === 1 ? ' encontrada' : ' encontradas') : ''}</span><div /></div>}
      {categoriesRes.status === 'success' && found.length > 0 && <AdSlot ad={plan['categories-02']} className="ad-before-grid" />}
      <section className="taxonomy-section">
        {categoriesRes.status === 'loading' && <LoadingBlock label="Carregando categorias…" />}
        {categoriesRes.status === 'error' && <ErrorBlock onRetry={categoriesRes.retry} title="Não foi possível carregar as categorias" />}
        {categoriesRes.status === 'success' && !categoriesRes.data.length && <EmptyState title="Nenhuma categoria cadastrada" />}
        {categoriesRes.status === 'success' && q && all.length > 0 && !found.length && <EmptyState title="Nenhuma categoria encontrada">Ajuste a pesquisa ou limpe o campo para ver todas as categorias.</EmptyState>}
        {categoriesRes.status === 'success' && found.length > 0 && <div className="cat-grid">{withGridAds(found, category => <CategoryTopic category={category} />, gridAds, category => category.slug)}</div>}
      </section>
      {categoriesRes.status === 'success' && found.length > 0 && <AdSlot ad={plan['categories-01']} />}
      {categoriesRes.status === 'success' && found.length > 0 && !q && <DiscoveryBand label="Estudos recentes e mais lidos" boxes={[
        ...readingBoxes,
      ]} />}
      <section className="taxonomy-cta"><div><span className="eyebrow">APROFUNDE SEUS CONHECIMENTOS</span><h2>Estude por coleções temáticas</h2><p>Cada tema reúne uma sequência de artigos sobre um mesmo assunto, para um estudo contínuo e organizado.</p></div><Link className="button" to="/temas">Explorar temas <ArrowRight size={16} aria-hidden="true" /></Link></section>
    </main>
  )
}

export function ThemesPage() {
  const [params, setParams] = useSearchParams()
  const page = readPage(params.get('pagina'))
  const q = params.get('q') || ''
  const category = params.get('categoria') || ''
  const [term, setTerm] = useState(q)
  const inputRef = useRef(null)
  const query = new URLSearchParams({ page: String(page) })
  if (q) query.set('q', q)
  if (category) query.set('categoria', category)
  const themesRes = useResource(`/themes/?${query}`)
  const catsRes = useResource('/categories/')
  const ads = usePageAds('themes')
  const [, setThemePage] = usePageParam(params, setParams, themesRes, 'temas-resultados')
  const update = changes => {
    setParams(withChanges(changes), { replace: true }) // sempre sobre a URL atual
  }
  const debounced = useDebounced(term) // 600 ms; Enter e X aplicam na hora
  useEffect(() => { if (debounced.trim() !== liveParam('q')) update({ q: debounced.trim() }) }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTerm(current => (current.trim() === q ? current : q)) }, [q])
  const clearAll = () => { setTerm(''); setParams(new URLSearchParams(), { replace: true }); inputRef.current?.focus() }
  useDocumentMeta({ title: 'Temas', description: 'Coleções de estudos bíblicos, teológicos e históricos da biblioteca Logos & História.' })
  const data = themesRes.data
  const ready = Boolean(data) && (themesRes.status === 'success' || themesRes.status === 'refreshing')
  const themes = data?.results ?? []
  const count = data?.count ?? 0
  const filtered = Boolean(q || category)
  const shown = ready ? themes.length : 0
  const readingBoxes = useReadingBoxes(!filtered)
  const { plan, width } = useAdPlan(ads, { 'themes-01': shown, 'themes-02': shown, 'themes-03': shown }, { page: 'themes', units: shown })
  const gridAds = layoutGrid(themes.length, [{ ad: plan['themes-03'], after: 3, kind: 'cell' }, { ad: plan['themes-02'], after: 6, kind: 'row' }], gridCols(width))
  return (
    <main id="conteudo" tabIndex="-1" className="page shell taxonomy-page themes-page ad-rails-host">
      {ready && themes.length > 0 && <SideRails ads={ads} regions={THEMES_RAILS} page="themes" content={themes.length} />}
      <PageIntro eyebrow="APROFUNDE SEUS ESTUDOS" title="Temas" lead="Explore nossas coleções de estudos bíblicos, teológicos e históricos." crumbs={[{ label: 'Biblioteca', to: '/artigos' }, { label: 'Temas', current: true }]} />
      <div className="saved-filters themes-filters">
        <form className="saved-search" role="search" onSubmit={event => { event.preventDefault(); update({ q: term.trim() }) }}><Search size={17} aria-hidden="true" /><label className="sr-only" htmlFor="themes-q">Pesquisar temas</label><input ref={inputRef} id="themes-q" value={term} onChange={event => setTerm(event.target.value)} placeholder="Pesquisar por título, descrição ou palavra-chave" />{term && <button type="button" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); update({ q: '' }); inputRef.current?.focus() }}><X size={16} aria-hidden="true" /></button>}</form>
        <div className="saved-selects"><label className="saved-select"><span className="sr-only">Categoria</span><select value={category} onChange={event => update({ categoria: event.target.value })}><option value="">Todas as categorias</option>{(Array.isArray(catsRes.data) ? catsRes.data : []).map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select><ChevronDown size={16} aria-hidden="true" /></label></div>
      </div>
      <div className="saved-bar" id="temas-resultados">
        <span aria-live="polite">{ready ? `${count} ${count === 1 ? 'tema' : 'temas'}${filtered ? (count === 1 ? ' encontrado' : ' encontrados') : ''}` : ' '}</span>
        <div>{filtered && <button type="button" className="saved-clear" onClick={clearAll}><FilterX size={15} aria-hidden="true" /> Limpar filtros</button>}</div>
      </div>
      {themesRes.status === 'loading' && !data && <LoadingBlock label="Carregando temas…" />}
      {themesRes.status === 'error' && !(themesRes.error?.status === 404 && page > 1) && <ErrorBlock onRetry={themesRes.retry} title="Não foi possível carregar os temas" />}
      {ready && themes.length > 0 && <div className={`tcard-grid ${themesRes.status === 'refreshing' ? 'is-refreshing' : ''}`} aria-busy={themesRes.status === 'refreshing'}>{withGridAds(themes, theme => <ThemeCard theme={theme} />, gridAds)}</div>}
      {ready && !themes.length && <EmptyState title={filtered ? 'Nenhum tema encontrado' : 'Nenhum tema publicado'}>{filtered ? 'Ajuste a pesquisa ou limpe os filtros.' : null}</EmptyState>}
      {ready && <Pager page={page} count={count} pageSize={PAGE_SIZE} onPage={setThemePage} noun={['tema', 'temas']} label="Paginação dos temas" />}
      {ready && themes.length > 0 && <AdSlot ad={plan['themes-01']} />}
      {ready && themes.length > 0 && !filtered && <DiscoveryBand label="Estudos dos temas" boxes={[
        ...readingBoxes,
      ]} />}
    </main>
  )
}
