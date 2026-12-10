import { useEffect, useMemo, useState } from 'react'
import { adsUrl } from '../lib/adApi'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ChevronRight, FilterX, Search, X } from 'lucide-react'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { AdSlot, EmptyState } from '../components/Editorial'
import { CardCarousel } from '../components/EditorialModules'
import { ErrorBlock, LoadingBlock } from '../components/DataState'
import { EventCard, EventProfile } from '../components/EventProfile'
import { Pager } from '../components/Pager'
import { Portrait } from '../components/PersonProfile'
import { useAdPlan } from '../hooks/useAdPlan'
import { useDebounced } from '../hooks/useDebounced'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useResource } from '../hooks/useResource'
import { pickFeatured } from '../lib/encyclopedia'
import { liveParam, readPage, withChanges } from '../lib/pagination'
import { useEventsDemo } from '../lib/peopleDemo'
import { NotFoundPage } from './AuthPages'
import { ModelPill } from './PeoplePage'

const PAGE_SIZE = 12
const NO_ADS = []
const listOf = data => (Array.isArray(data) ? data : data?.results ?? [])

function usePageAds(enabled = true) {
  const res = useResource(enabled ? adsUrl('events') : null)
  return Array.isArray(res.data) ? res.data : NO_ADS
}

/** Item de “Conexões históricas”: link quando o destino existe; “Em breve” (sem link) para módulos futuros. */
function Connection({ item }) {
  const body = <>
    <span className="pp-periods-media"><Portrait image={item.image} sizes="140px" /></span>
    <span><small>{item.eyebrow}</small><b>{item.title}</b>{!item.to && <em className="ev-soon">Em breve</em>}</span>
  </>
  return item.to ? <Link to={item.to}>{body}</Link> : <span className="ev-connection is-soon" aria-disabled="true">{body}</span>
}

// ---------------------------------------------------------------- /eventos (PDF p. 3)
export function EventsPage() {
  useDocumentMeta({ title: 'Eventos históricos', description: 'Acontecimentos, contextos e transformações da história.' })
  const demo = useEventsDemo()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') || ''
  const periodo = params.get('periodo') || ''
  const tipo = params.get('tipo') || ''
  const ordem = params.get('ordem') === 'cronologia' ? 'cronologia' : ''
  const all = params.get('ver') === 'todos'
  const page = readPage(params.get('page'))
  const gridMode = Boolean(q || periodo || tipo || ordem || all)
  const [term, setTerm] = useState(q)
  const debounced = useDebounced(term)
  const update = changes => setParams(withChanges(changes), { replace: true })
  useEffect(() => { if (debounced.trim() !== liveParam('q')) update({ q: debounced.trim() }) }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTerm(current => (current.trim() === q ? current : q)) }, [q])

  const query = new URLSearchParams(Object.entries({ q, periodo, tipo, ordem, page: page > 1 ? page : '', page_size: PAGE_SIZE }).filter(([, v]) => v)).toString()
  const real = !demo.enabled
  const res = useResource(real ? `/events/?${query}` : null, { keepPrevious: true })
  const periodsRes = useResource(real ? '/periods/' : null)
  const kindsRes = useResource(real ? '/events/kinds/' : null)
  const data = demo.mod ? demo.mod.demoEventList({ q, periodo, tipo, ordem }) : res.data
  const periods = (demo.mod ? demo.mod.DEMO_EVENT_PERIODS : listOf(periodsRes.data)).filter(p => p.events_count > 0)
  const kinds = (demo.mod ? demo.mod.DEMO_KINDS : listOf(kindsRes.data)).filter(k => k.count > 0)
  const status = demo.enabled ? (demo.mod ? 'success' : 'loading') : res.status
  const items = data?.results ?? []
  const count = data?.count ?? 0
  const ready = status === 'success' || status === 'refreshing'
  const keep = demo.allowed && !demo.enabled ? '&visualizacao=real' : ''

  const ads = usePageAds()
  const shown = ready ? items.length : 0
  const { plan } = useAdPlan(ads, { 'events-01': shown, 'events-02': shown }, { page: 'events', units: shown })

  const featured = !gridMode ? pickFeatured(items) : null
  const others = featured ? items.filter(e => e.id !== featured.id) : []
  // Conexões: no modelo, as do esboço; com dados reais, os períodos que têm eventos publicados e o acesso aos Personagens.
  const connections = demo.mod ? demo.mod.DEMO_CONNECTIONS : [
    ...periods.slice(0, 3).map(p => ({ key: p.slug, eyebrow: p.eyebrow || 'PERÍODO', title: p.name, to: `/eventos?periodo=${p.slug}${keep}`, image: p.image || items.find(e => e.period?.slug === p.slug)?.image })),
    { key: 'personagens', eyebrow: 'PERSONAGENS', title: 'Personagens históricos', to: '/personagens' },
  ]
  const clearAll = () => { setTerm(''); setParams(new URLSearchParams(keep ? 'visualizacao=real' : ''), { replace: true }) }

  return (
    <main id="conteudo" tabIndex="-1" className="page shell pp-page ev-page">
      <ModelPill demo={demo} />
      <header className="page-intro taxonomy-intro">
        <Breadcrumbs items={[{ label: 'Enciclopédia' }, { label: 'Eventos históricos', current: true }]} />
        <span className="eyebrow">EVENTOS HISTÓRICOS</span><h1>Eventos históricos</h1><p className="lead">Acontecimentos, contextos e transformações da história.</p><i className="taxonomy-rule" aria-hidden="true" />
      </header>

      <form className="pp-search" role="search" onSubmit={event => { event.preventDefault(); update({ q: term.trim() }) }}>
        <Search size={20} aria-hidden="true" /><label className="sr-only" htmlFor="ev-q">Pesquisar eventos</label>
        <input id="ev-q" type="search" placeholder="Pesquisar acontecimentos, lugares ou períodos" value={term} onChange={event => setTerm(event.target.value)} />
        {term && <button type="button" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); update({ q: '' }) }}><X size={16} /></button>}
      </form>
      <div className="pp-filters">
        <label className="pp-filter"><span className="sr-only">Período</span><select value={periodo} onChange={event => update({ periodo: event.target.value })}><option value="">Todos os períodos</option>{periods.map(p => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select></label>
        <label className="pp-filter"><span className="sr-only">Tipo de evento</span><select value={tipo} onChange={event => update({ tipo: event.target.value })}><option value="">Todos os tipos</option>{kinds.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
        <label className={`pp-filter ${ordem ? 'is-active' : ''}`}><span className="sr-only">Ordenação</span><select value={ordem} onChange={event => update({ ordem: event.target.value })}><option value="">Mais recentes no portal</option><option value="cronologia">Cronologia histórica</option></select></label>
        {gridMode && <button type="button" className="pp-filter pp-clear" onClick={clearAll}><FilterX size={15} aria-hidden="true" /> Limpar filtros</button>}
      </div>

      {status === 'loading' && <LoadingBlock label="Carregando eventos…" />}
      {status === 'error' && <ErrorBlock onRetry={res.retry} title="Não foi possível carregar os eventos" />}
      {ready && count === 0 && (gridMode
        ? <EmptyState title="Nenhum evento encontrado">Ajuste a pesquisa ou os filtros para ampliar a busca.</EmptyState>
        : <EmptyState title="Nenhum evento publicado ainda">Os eventos históricos serão publicados aqui com datas e fontes verificadas.</EmptyState>)}

      {ready && featured && <>
        <div className="pp-top ev-top">
          <article className="ev-featured">
            <span className="ev-featured-media"><Portrait image={featured.image} eager sizes="(max-width: 1100px) 100vw, 740px" /></span>
            <div className="ev-featured-body">
              <span className="eyebrow">{featured.kind === 'context' ? 'CONTEXTO EM DESTAQUE' : 'EVENTO EM DESTAQUE'}</span>
              <h2>{featured.title}</h2>
              {featured.summary && <p>{featured.summary}</p>}
              <Link className="pp-btn" to={featured.url}>Explorar evento</Link>
            </div>
          </article>
          {connections.length > 0 && <aside className="pp-periods ev-connections" aria-labelledby="ev-conn-title">
            <h2 id="ev-conn-title">Conexões históricas</h2>
            <ul>{connections.map(item => <li key={item.key}><Connection item={item} /></li>)}</ul>
          </aside>}
        </div>
        <AdSlot ad={plan['events-01']} />
        {others.length > 0 && <section className="pp-others ev-others" aria-labelledby="ev-others-title">
          <div className="pp-section-head"><h2 id="ev-others-title">Acontecimentos para explorar</h2>{count > 1 && <Link to={`/eventos?ver=todos${keep}`}>Todos os eventos <ChevronRight size={16} aria-hidden="true" /></Link>}</div>
          <CardCarousel items={others} getKey={e => e.id} label="Acontecimentos para explorar" perView={{ desktop: 3, tablet: 2, mobile: 1 }} renderItem={e => <EventCard event={e} />} />
        </section>}
      </>}

      {ready && gridMode && count > 0 && <section className="pp-results" aria-label="Resultados">
        <p className="pp-count" aria-live="polite">{count} {count === 1 ? 'evento' : 'eventos'}{q || periodo || tipo ? (count === 1 ? ' encontrado' : ' encontrados') : ''}{ordem ? ' · em ordem cronológica' : ''}</p>
        <div className={`pp-grid ev-grid ${status === 'refreshing' ? 'is-refreshing' : ''}`}>{items.map(e => <EventCard key={e.id} event={e} />)}</div>
        {items.length >= 6 && <AdSlot ad={plan['events-02']} />}
        <Pager page={page} count={count} pageSize={PAGE_SIZE} onPage={target => setParams(withChanges({ page: target > 1 ? String(target) : '' }, { keepPage: true }))} noun={['evento', 'eventos']} />
      </section>}
    </main>
  )
}

// ---------------------------------------------------------------- /eventos/:slug (PDF p. 4)
export function EventPage() {
  const { slug } = useParams()
  const demo = useEventsDemo()
  const demoEvent = useMemo(() => demo.mod?.demoEvent(slug) || null, [demo.mod, slug])
  const res = useResource(demo.pending || demoEvent ? null : `/events/${slug}/`)
  const event = demoEvent || res.data
  const ads = usePageAds(!demoEvent)
  const { plan } = useAdPlan(ads, { 'events-03': event ? 12 : 0 }, { page: 'events' })
  useDocumentMeta({ title: event?.seo_title || event?.title || 'Eventos históricos', description: event?.seo_description || event?.summary || 'Ficha histórica do Lógos & História.', type: 'article', ...(event?.image?.url ? { image: event.image.url } : {}) })

  if (!demoEvent && res.status === 'error' && res.error?.status === 404) return <NotFoundPage />
  return (
    <main id="conteudo" tabIndex="-1" className="page pp-person ev-event">
      <ModelPill demo={demo} />
      {!event && (demo.pending || res.status === 'loading') && <div className="shell"><LoadingBlock label="Carregando evento…" /></div>}
      {!event && res.status === 'error' && <div className="shell"><ErrorBlock onRetry={res.retry} title="Não foi possível carregar o evento" /></div>}
      {event && <EventProfile event={event} ad={<AdSlot ad={plan['events-03']} />} />}
    </main>
  )
}
