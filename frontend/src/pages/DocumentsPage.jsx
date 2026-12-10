import { useEffect, useMemo, useState } from 'react'
import { adsUrl } from '../lib/adApi'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ChevronRight, FilterX, Search, X } from 'lucide-react'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { AdSlot, EmptyState } from '../components/Editorial'
import { ErrorBlock, LoadingBlock } from '../components/DataState'
import { DocumentCard, DocumentProfile } from '../components/DocumentProfile'
import { Pager } from '../components/Pager'
import { Portrait } from '../components/PersonProfile'
import { useAdPlan } from '../hooks/useAdPlan'
import { useDebounced } from '../hooks/useDebounced'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useResource } from '../hooks/useResource'
import { AVAILABILITY, ORDERS } from '../lib/documents'
import { liveParam, readPage, withChanges } from '../lib/pagination'
import { useDocumentsDemo } from '../lib/peopleDemo'
import { NotFoundPage } from './AuthPages'
import { ModelPill } from './PeoplePage'

const PAGE_SIZE = 12
const NO_ADS = []
const FILTERS = ['q', 'tipo', 'periodo', 'area', 'seculo', 'idioma', 'disponibilidade']

function usePageAds() {
  const res = useResource(adsUrl('documents'))
  return Array.isArray(res.data) ? res.data : NO_ADS
}

function Select({ label, value, onChange, options, all }) {
  if (!options.length) return null
  return <label className="pp-filter doc-filter"><span className="sr-only">{label}</span>
    <select value={value} onChange={event => onChange(event.target.value)} aria-label={label}>
      {all && <option value="">{all}</option>}
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </label>
}

function SideItem({ eyebrow, title, to, image, extra }) {
  const body = <>{image !== undefined && <span className="gl-side-media"><Portrait image={image} sizes="140px" /></span>}<span><small>{eyebrow}</small><b>{title}</b>{extra && <em className="doc-side-extra">{extra}</em>}</span></>
  return <li className={image === undefined ? 'is-text' : ''}>{to ? <Link to={to}>{body}</Link> : <span>{body}</span>}</li>
}

// ---------------------------------------------------------------- /documentos (PDF p. 8)
export function DocumentsPage() {
  useDocumentMeta({ title: 'Documentos históricos', description: 'Fontes primárias, textos, traduções e comentários contextualizados, com procedência e direitos verificados.' })
  const demo = useDocumentsDemo()
  const [params, setParams] = useSearchParams()
  const filters = Object.fromEntries(FILTERS.map(k => [k, params.get(k) || '']))
  const ordem = params.get('ordem') || ''
  const page = readPage(params.get('page'))
  const filtering = FILTERS.some(k => filters[k])
  const [term, setTerm] = useState(filters.q)
  const debounced = useDebounced(term)
  const update = changes => setParams(withChanges(changes), { replace: true })
  useEffect(() => { if (debounced.trim() !== liveParam('q')) update({ q: debounced.trim() }) }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTerm(current => (current.trim() === filters.q ? current : filters.q)) }, [filters.q])

  const listQuery = new URLSearchParams(Object.entries({ ...filters, ordem, page: page > 1 ? page : '', page_size: PAGE_SIZE }).filter(([, v]) => v)).toString()
  const real = !demo.enabled
  const res = useResource(real ? `/documents/?${listQuery}` : null, { keepPrevious: true })
  const indexRes = useResource(real ? '/documents/index/' : null)
  const data = demo.mod ? demo.mod.demoDocumentList({ ...filters, ordem }) : res.data
  const index = demo.mod ? demo.mod.demoDocumentIndex() : indexRes.data
  const status = demo.enabled ? (demo.mod ? 'success' : 'loading') : res.status
  const ready = status === 'success' || status === 'refreshing'
  const count = data?.count ?? 0
  const all = data?.results ?? []
  const items = demo.mod ? all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : all
  const top = !filtering && page === 1
  const keep = demo.allowed && !demo.enabled ? '?visualizacao=real' : ''
  // Painel principal: no modelo, a apresentação editorial do esboço; com dados reais, o documento em destaque.
  const featured = top ? (demo.mod ? null : index?.featured) : null
  const feature = top && demo.mod ? demo.mod.DEMO_FEATURE : featured ? {
    eyebrow: featured.type?.name?.toUpperCase() || 'DOCUMENTO EM DESTAQUE', title: featured.title, text: featured.summary, cta: 'Consultar documento',
    image: featured.image, to: `${featured.url}${keep}`, meta: [featured.author, featured.range].filter(Boolean).join(' · '),
  } : null
  const grid = featured ? items.filter(d => d.id !== featured.id) : items
  // Coluna lateral: fontes complementares do destaque; sem elas, “Explore as fontes” por tipo (contagem real).
  const complementary = (featured?.related || []).map(d => ({ key: d.id, eyebrow: (d.type?.name || 'DOCUMENTO').toUpperCase(), title: d.title, to: `${d.url}${keep}`, image: d.image }))
  const sources = demo.mod ? demo.mod.DEMO_SOURCES : (index?.types || []).slice(0, 4).map(t => ({ key: t.slug, eyebrow: t.name.toUpperCase(), title: `${t.count} ${t.count === 1 ? 'documento' : 'documentos'}`, to: `/documentos?tipo=${t.slug}${keep ? '&visualizacao=real' : ''}` }))
  const side = complementary.length ? complementary : sources

  const ads = usePageAds()
  const shown = ready ? grid.length : 0
  const { plan } = useAdPlan(ads, { 'documents-01': shown }, { page: 'documents', units: shown })
  const clearAll = () => { setTerm(''); setParams(new URLSearchParams(keep ? 'visualizacao=real' : ''), { replace: true }) }
  const opts = {
    tipo: (index?.types || []).map(t => ({ value: t.slug, label: `${t.name} (${t.count})` })),
    periodo: (index?.periods || []).map(p => ({ value: p.slug, label: `${p.name} (${p.count})` })),
    area: (index?.areas || []).map(a => ({ value: a.slug, label: `${a.name} (${a.count})` })),
    seculo: (index?.centuries || []).map(c => ({ value: String(c.value), label: `${c.label} (${c.count})` })),
    idioma: (index?.languages || []).map(l => ({ value: l.slug, label: `${l.name} (${l.count})` })),
    disponibilidade: AVAILABILITY.map(a => ({ value: a.slug, label: `${a.label} (${(index?.availability || []).find(x => x.slug === a.slug)?.count ?? 0})` })),
  }

  return (
    <main id="conteudo" tabIndex="-1" className="page shell pp-page doc-page">
      <ModelPill demo={demo} />
      <header className="page-intro taxonomy-intro">
        <Breadcrumbs items={[{ label: 'Biblioteca' }, { label: 'Documentos históricos', current: true }]} />
        <span className="eyebrow">DOCUMENTOS HISTÓRICOS</span><h1>Documentos históricos</h1><p className="lead">Fontes primárias, textos, traduções e comentários contextualizados.</p><i className="taxonomy-rule" aria-hidden="true" />
      </header>

      <form className="pp-search" role="search" onSubmit={event => { event.preventDefault(); update({ q: term.trim() }) }}>
        <Search size={20} aria-hidden="true" /><label className="sr-only" htmlFor="doc-q">Pesquisar documentos</label>
        <input id="doc-q" type="search" data-instant-search placeholder="Pesquisar título, autoria, tipo de fonte ou palavra-chave" value={term} onChange={event => setTerm(event.target.value)} />
        {term && <button type="button" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); update({ q: '' }) }}><X size={16} /></button>}
      </form>
      <div className="doc-filters" role="group" aria-label="Filtros dos documentos">
        <Select label="Tipo de documento" all="Todos os tipos" value={filters.tipo} onChange={v => update({ tipo: v })} options={opts.tipo} />
        <Select label="Período histórico" all="Período histórico" value={filters.periodo} onChange={v => update({ periodo: v })} options={opts.periodo} />
        <Select label="Área de conhecimento" all="Área de conhecimento" value={filters.area} onChange={v => update({ area: v })} options={opts.area} />
        <Select label="Século" all="Século" value={filters.seculo} onChange={v => update({ seculo: v })} options={opts.seculo} />
        <Select label="Idioma" all="Idioma" value={filters.idioma} onChange={v => update({ idioma: v })} options={opts.idioma} />
        <Select label="Disponibilidade" all="Disponibilidade" value={filters.disponibilidade} onChange={v => update({ disponibilidade: v })} options={opts.disponibilidade} />
        <Select label="Ordenar" value={ordem} onChange={v => update({ ordem: v })} options={ORDERS} />
        {filtering && <button type="button" className="gl-clear" onClick={clearAll}><FilterX size={15} aria-hidden="true" /> Limpar filtros</button>}
      </div>

      {status === 'loading' && <LoadingBlock label="Carregando documentos…" />}
      {status === 'error' && <ErrorBlock onRetry={res.retry} title="Não foi possível carregar os documentos" />}
      {ready && count === 0 && (filtering
        ? <EmptyState title="Nenhum documento encontrado">Ajuste a pesquisa ou os filtros para ampliar a busca.</EmptyState>
        : <EmptyState title="Ainda não há documentos publicados">Os documentos serão publicados aqui com procedência, contexto e direitos verificados.</EmptyState>)}

      {ready && feature && count > 0 && <div className="doc-top">
        <article className="doc-feature">
          <span className="doc-feature-media"><Portrait image={feature.image} eager sizes="(max-width: 900px) 100vw, 800px" /></span>
          <div className="doc-feature-body">
            <span className="eyebrow">{feature.eyebrow}</span>
            <h2>{feature.title}</h2>
            {feature.meta && <small>{feature.meta}</small>}
            {feature.text && <p>{feature.text}</p>}
            {feature.to ? <Link className="pp-btn" to={feature.to}>{feature.cta} <ChevronRight size={16} aria-hidden="true" /></Link>
              : <a className="pp-btn" href="#doc-results-title">{feature.cta} <ChevronRight size={16} aria-hidden="true" /></a>}
          </div>
        </article>
        {side.length > 0 && <aside className="gl-side doc-side-list" aria-labelledby="doc-side-title">
          <h2 id="doc-side-title">{complementary.length ? 'Fontes complementares' : 'Explore as fontes'}</h2>
          <ul>{side.map(item => <SideItem key={item.key} {...item} />)}</ul>
        </aside>}
      </div>}

      {ready && grid.length > 0 && <section className="gl-results doc-results" aria-labelledby="doc-results-title">
        <div className="pp-section-head">
          <h2 id="doc-results-title">{filtering ? 'Resultados' : 'Documentos para explorar'}</h2>
          <p className="pp-count" aria-live="polite">{count} {count === 1 ? 'documento' : 'documentos'}{filtering ? (count === 1 ? ' encontrado' : ' encontrados') : ''}</p>
        </div>
        <div className={`doc-grid ${status === 'refreshing' ? 'is-refreshing' : ''}`}>{grid.map(d => <DocumentCard key={d.id} doc={keep ? { ...d, url: `${d.url}${keep}` } : d} />)}</div>
        {grid.length >= 6 && <AdSlot ad={plan['documents-01']} />}
        <Pager page={page} count={count} pageSize={PAGE_SIZE} onPage={target => setParams(withChanges({ page: target > 1 ? String(target) : '' }, { keepPage: true }))} noun={['documento', 'documentos']} />
      </section>}
    </main>
  )
}

// ---------------------------------------------------------------- /documentos/:slug (PDF p. 9)
export function DocumentPage() {
  const { slug } = useParams()
  const demo = useDocumentsDemo()
  const demoDoc = useMemo(() => demo.mod?.demoDocument(slug) || null, [demo.mod, slug])
  const res = useResource(demo.pending || demoDoc ? null : `/documents/${slug}/`)
  const doc = demoDoc || res.data
  useDocumentMeta({ title: doc?.seo_title || doc?.title || 'Documentos históricos', description: doc?.seo_description || doc?.summary || 'Documento histórico do Lógos & História.', type: 'article', ...(doc?.image?.url ? { image: doc.image.url } : {}) })

  if (!demoDoc && res.status === 'error' && res.error?.status === 404) return <NotFoundPage />
  return (
    <main id="conteudo" tabIndex="-1" className="page pp-person doc-document">
      <ModelPill demo={demo} />
      {!doc && (demo.pending || res.status === 'loading') && <div className="shell"><LoadingBlock label="Carregando documento…" /></div>}
      {!doc && res.status === 'error' && <div className="shell"><ErrorBlock onRetry={res.retry} title="Não foi possível carregar o documento" /></div>}
      {doc && <DocumentProfile key={doc.slug} doc={doc} />}
    </main>
  )
}
