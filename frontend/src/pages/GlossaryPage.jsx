import { useEffect, useMemo, useState } from 'react'
import { adsUrl } from '../lib/adApi'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ChevronRight, FilterX, Search, X } from 'lucide-react'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { AdSlot, EmptyState } from '../components/Editorial'
import { ErrorBlock, LoadingBlock } from '../components/DataState'
import { TermCard, TermProfile } from '../components/GlossaryProfile'
import { Pager } from '../components/Pager'
import { Portrait } from '../components/PersonProfile'
import { useAdPlan } from '../hooks/useAdPlan'
import { useDebounced } from '../hooks/useDebounced'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useResource } from '../hooks/useResource'
import { LETTERS } from '../lib/glossary'
import { liveParam, readPage, withChanges } from '../lib/pagination'
import { useGlossaryDemo } from '../lib/peopleDemo'
import { NotFoundPage } from './AuthPages'
import { ModelPill } from './PeoplePage'

const PAGE_SIZE = 12
const NO_ADS = []

function usePageAds(enabled = true) {
  const res = useResource(enabled ? adsUrl('glossary') : null)
  return Array.isArray(res.data) ? res.data : NO_ADS
}

function SideItem({ eyebrow, title, to, image }) {
  const body = <><span className="gl-side-media"><Portrait image={image} sizes="140px" /></span><span><small>{eyebrow}</small><b>{title}</b></span></>
  return <li>{to ? <Link to={to}>{body}</Link> : <span aria-disabled="true">{body}</span>}</li>
}

// ---------------------------------------------------------------- /glossario (PDF p. 6)
export function GlossaryPage() {
  useDocumentMeta({ title: 'Glossário', description: 'Conceitos, termos e expressões essenciais para os estudos teológicos, bíblicos, filosóficos e históricos.' })
  const demo = useGlossaryDemo()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') || ''
  const letra = (params.get('letra') || '').toUpperCase()
  const area = params.get('area') || ''
  const periodo = params.get('periodo') || ''
  const page = readPage(params.get('page'))
  const filtering = Boolean(q || letra || area || periodo)
  const [term, setTerm] = useState(q)
  const debounced = useDebounced(term)
  const update = changes => setParams(withChanges(changes), { replace: true })
  useEffect(() => { if (debounced.trim() !== liveParam('q')) update({ q: debounced.trim() }) }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTerm(current => (current.trim() === q ? current : q)) }, [q])

  const filters = { q, letra, area, periodo }
  const listQuery = new URLSearchParams(Object.entries({ ...filters, page: page > 1 ? page : '', page_size: PAGE_SIZE }).filter(([, v]) => v)).toString()
  const indexQuery = new URLSearchParams(Object.entries({ q, area, periodo }).filter(([, v]) => v)).toString()
  const real = !demo.enabled
  const res = useResource(real ? `/glossary/?${listQuery}` : null, { keepPrevious: true })
  const indexRes = useResource(real ? `/glossary/index/?${indexQuery}` : null, { keepPrevious: true })
  const data = demo.mod ? demo.mod.demoGlossaryList(filters) : res.data
  const index = demo.mod ? demo.mod.demoGlossaryIndex(filters) : indexRes.data
  const status = demo.enabled ? (demo.mod ? 'success' : 'loading') : res.status
  const ready = status === 'success' || status === 'refreshing'
  const count = data?.count ?? 0
  const all = data?.results ?? []
  const items = demo.mod ? all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : all
  const featured = !filtering && page === 1 ? index?.featured : null
  const grid = featured ? items.filter(t => t.id !== featured.id) : items
  const letters = index?.letters || LETTERS.map(letter => ({ letter, count: 0 }))
  const areas = index?.areas || []
  const periods = index?.periods || []
  const keep = demo.allowed && !demo.enabled ? '&visualizacao=real' : ''
  // Coluna editorial: estudos (artigos) explicitamente ligados ao conceito em destaque; no modelo, os do esboço.
  const studies = demo.mod ? demo.mod.DEMO_STUDIES.map(s => ({ key: s.id, eyebrow: s.eyebrow, title: s.title, image: s.image }))
    : (featured?.studies || []).map(a => ({ key: a.id, eyebrow: a.theme?.toUpperCase() || 'ESTUDO', title: a.title, to: a.url, image: a.cover_image }))
  const selected = !studies.length && featured ? grid.slice(0, 3).map(t => ({ key: t.id, eyebrow: (t.areas?.[0] || 'CONCEITO').toUpperCase(), title: t.term, to: t.url, image: t.image })) : []
  const side = studies.length ? studies : selected

  const ads = usePageAds()
  const shown = ready ? grid.length : 0
  const { plan } = useAdPlan(ads, { 'glossary-01': shown }, { page: 'glossary', units: shown })
  const clearAll = () => { setTerm(''); setParams(new URLSearchParams(keep ? 'visualizacao=real' : ''), { replace: true }) }
  const setLetter = value => update({ letra: value === letra ? '' : value })

  return (
    <main id="conteudo" tabIndex="-1" className="page shell pp-page gl-page">
      <ModelPill demo={demo} />
      <header className="page-intro taxonomy-intro">
        <Breadcrumbs items={[{ label: 'Enciclopédia' }, { label: 'Glossário', current: true }]} />
        <span className="eyebrow">GLOSSÁRIO</span><h1>Glossário teológico e histórico</h1><p className="lead">Encontre conceitos, termos e expressões essenciais para os seus estudos.</p><i className="taxonomy-rule" aria-hidden="true" />
      </header>

      <form className="pp-search" role="search" onSubmit={event => { event.preventDefault(); update({ q: term.trim() }) }}>
        <Search size={20} aria-hidden="true" /><label className="sr-only" htmlFor="gl-q">Pesquisar no glossário</label>
        <input id="gl-q" type="search" data-instant-search placeholder="Pesquisar termo, sinônimo ou definição" value={term} onChange={event => setTerm(event.target.value)} />
        {term && <button type="button" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); update({ q: '' }) }}><X size={16} /></button>}
      </form>
      <div className="gl-areas" role="group" aria-label="Áreas de conhecimento">
        <button type="button" className={!area ? 'is-active' : ''} aria-pressed={!area} onClick={() => update({ area: '' })}>Todos</button>
        {areas.map(a => <button key={a.slug} type="button" className={area === a.slug ? 'is-active' : ''} aria-pressed={area === a.slug} onClick={() => update({ area: area === a.slug ? '' : a.slug })}>{a.name}</button>)}
        {periods.length > 0 && <label className="pp-filter"><span className="sr-only">Período</span><select value={periodo} onChange={event => update({ periodo: event.target.value })}><option value="">Todos os períodos</option>{periods.map(p => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select></label>}
        {filtering && <button type="button" className="gl-clear" onClick={clearAll}><FilterX size={15} aria-hidden="true" /> Limpar filtros</button>}
      </div>
      <nav className="gl-az" aria-label="Navegação alfabética">
        <button type="button" className={!letra ? 'is-active' : ''} aria-pressed={!letra} onClick={() => update({ letra: '' })}>Todos</button>
        {letters.map(({ letter, count: n }) => <button key={letter} type="button" className={`${letra === letter ? 'is-active' : ''}${n ? '' : ' is-empty'}`} aria-pressed={letra === letter} disabled={!n && letra !== letter} title={n ? `${n} ${n === 1 ? 'conceito' : 'conceitos'}` : 'Sem conceitos publicados nesta letra'} onClick={() => setLetter(letter)}>{letter}</button>)}
      </nav>

      {status === 'loading' && <LoadingBlock label="Carregando o glossário…" />}
      {status === 'error' && <ErrorBlock onRetry={res.retry} title="Não foi possível carregar o glossário" />}
      {ready && count === 0 && (filtering
        ? <EmptyState title="Nenhum conceito encontrado">Ajuste a pesquisa, a letra ou a área para ampliar a busca.</EmptyState>
        : <EmptyState title="O glossário ainda não tem conceitos publicados">Os conceitos serão publicados aqui com definições e fontes verificadas.</EmptyState>)}

      {ready && featured && <div className="gl-top">
        <article className="gl-featured">
          <span className="gl-featured-media"><Portrait image={featured.image} eager sizes="(max-width: 900px) 100vw, 420px" /></span>
          <div className="gl-featured-body">
            <span className="eyebrow">CONCEITO EM DESTAQUE</span>
            <h2>{featured.term}</h2>
            {featured.summary && <p>{featured.summary}</p>}
            <Link className="pp-btn" to={`${featured.url}${keep ? '?visualizacao=real' : ''}`}>Consultar conceito <ChevronRight size={16} aria-hidden="true" /></Link>
          </div>
        </article>
        {side.length > 0 && <aside className="gl-side" aria-labelledby="gl-side-title">
          <h2 id="gl-side-title">{studies.length ? 'Estudos relacionados' : 'Conceitos selecionados'}</h2>
          <ul>{side.map(item => <SideItem key={item.key} {...item} />)}</ul>
        </aside>}
      </div>}

      {ready && grid.length > 0 && <section className="gl-results" aria-labelledby="gl-results-title">
        <div className="pp-section-head">
          <h2 id="gl-results-title">{filtering ? (letra && !q && !area && !periodo ? `Conceitos em ${letra}` : 'Resultados') : 'Explore os conceitos'}</h2>
          <p className="pp-count" aria-live="polite">{count} {count === 1 ? 'conceito' : 'conceitos'}{filtering ? (count === 1 ? ' encontrado' : ' encontrados') : ' · A–Z'}</p>
        </div>
        <div className={`gl-grid ${status === 'refreshing' ? 'is-refreshing' : ''}`}>{grid.map(t => <TermCard key={t.id} term={t} />)}</div>
        {grid.length >= 6 && <AdSlot ad={plan['glossary-01']} />}
        <Pager page={page} count={count} pageSize={PAGE_SIZE} onPage={target => setParams(withChanges({ page: target > 1 ? String(target) : '' }, { keepPage: true }))} noun={['conceito', 'conceitos']} />
      </section>}
    </main>
  )
}

// ---------------------------------------------------------------- /glossario/:slug (PDF p. 7)
export function GlossaryTermPage() {
  const { slug } = useParams()
  const demo = useGlossaryDemo()
  const demoTerm = useMemo(() => demo.mod?.demoTerm(slug) || null, [demo.mod, slug])
  const res = useResource(demo.pending || demoTerm ? null : `/glossary/${slug}/`)
  const term = demoTerm || res.data
  useDocumentMeta({ title: term?.seo_title || term?.term || 'Glossário', description: term?.seo_description || term?.summary || 'Conceito do glossário do Lógos & História.', type: 'article', ...(term?.image?.url ? { image: term.image.url } : {}) })

  if (!demoTerm && res.status === 'error' && res.error?.status === 404) return <NotFoundPage />
  return (
    <main id="conteudo" tabIndex="-1" className="page pp-person gl-term">
      <ModelPill demo={demo} />
      {!term && (demo.pending || res.status === 'loading') && <div className="shell"><LoadingBlock label="Carregando conceito…" /></div>}
      {!term && res.status === 'error' && <div className="shell"><ErrorBlock onRetry={res.retry} title="Não foi possível carregar o conceito" /></div>}
      {term && <TermProfile term={term} />}
    </main>
  )
}
