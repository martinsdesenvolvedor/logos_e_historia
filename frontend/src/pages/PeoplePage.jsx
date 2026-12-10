import { useEffect, useMemo, useState } from 'react'
import { adsUrl } from '../lib/adApi'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDownAZ, ChevronRight, FilterX, Search, X } from 'lucide-react'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { AdSlot, EmptyState } from '../components/Editorial'
import { CardCarousel } from '../components/EditorialModules'
import { ErrorBlock, LoadingBlock } from '../components/DataState'
import { Pager } from '../components/Pager'
import { PersonCardH, PersonProfile, Portrait } from '../components/PersonProfile'
import { useAdPlan } from '../hooks/useAdPlan'
import { useDebounced } from '../hooks/useDebounced'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useResource } from '../hooks/useResource'
import { liveParam, readPage, withChanges } from '../lib/pagination'
import { usePeopleDemo } from '../lib/peopleDemo'
import { NotFoundPage } from './AuthPages'

const PAGE_SIZE = 12
const NO_ADS = []
const listOf = data => (Array.isArray(data) ? data : data?.results ?? [])

/** Selo do ensaio (igual ao da Home): alterna entre o modelo demonstrativo e os dados reais publicados. */
export function ModelPill({ demo }) {
  const { pathname, search } = useLocation()
  if (!demo.allowed) return null
  const params = new URLSearchParams(search)
  const real = params.get('visualizacao') === 'real'
  if (real) params.delete('visualizacao'); else params.set('visualizacao', 'real')
  const to = `${pathname}${params.toString() ? `?${params}` : ''}`
  return <div className="model-pill" role="note">{real ? <><b>Dados reais</b><Link to={to}>Ver modelo</Link></> : <><b title="Conteúdo demonstrativo com as imagens do esboço; existe só no ensaio; nada foi gravado.">Modelo · demonstração</b><Link to={to}>Ver dados reais</Link></>}</div>
}

function usePageAds(enabled = true) {
  const res = useResource(enabled ? adsUrl('characters') : null)
  return Array.isArray(res.data) ? res.data : NO_ADS
}

// ---------------------------------------------------------------- /personagens (PDF p. 1)
export function PeoplePage() {
  useDocumentMeta({ title: 'Personagens históricos', description: 'Conheça trajetórias, ideias e legados que atravessam os séculos.' })
  const demo = usePeopleDemo()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') || ''
  const periodo = params.get('periodo') || ''
  const area = params.get('area') || ''
  const ordem = params.get('ordem') === 'alfabetica' ? 'alfabetica' : ''
  const all = params.get('ver') === 'todos'
  const page = readPage(params.get('page'))
  const gridMode = Boolean(q || periodo || area || ordem || all)
  const [term, setTerm] = useState(q)
  const debounced = useDebounced(term)
  const update = changes => setParams(withChanges(changes), { replace: true })
  useEffect(() => { if (debounced.trim() !== liveParam('q')) update({ q: debounced.trim() }) }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTerm(current => (current.trim() === q ? current : q)) }, [q])

  const query = new URLSearchParams(Object.entries({ q, periodo, area, ordem, page: page > 1 ? page : '', page_size: PAGE_SIZE }).filter(([, v]) => v)).toString()
  const real = !demo.enabled
  const res = useResource(real ? `/people/?${query}` : null, { keepPrevious: true })
  const periodsRes = useResource(real ? '/periods/' : null)
  const areasRes = useResource(real ? '/areas/' : null)
  const data = demo.mod ? demo.mod.demoList({ q, periodo, area, ordem }) : res.data
  const periods = (demo.mod ? demo.mod.DEMO_PERIODS : listOf(periodsRes.data)).filter(p => p.people_count > 0)
  const areas = (demo.mod ? demo.mod.DEMO_AREAS : listOf(areasRes.data)).filter(a => a.people_count > 0)
  const status = demo.enabled ? (demo.mod ? 'success' : 'loading') : res.status
  const items = data?.results ?? []
  const count = data?.count ?? 0
  const ready = status === 'success' || status === 'refreshing'

  const ads = usePageAds()
  const shown = ready ? items.length : 0
  const { plan } = useAdPlan(ads, { 'characters-01': shown, 'characters-02': shown }, { page: 'characters', units: shown })

  const featured = !gridMode ? items.find(p => p.featured) || items[0] : null
  const others = featured ? items.filter(p => p.id !== featured.id) : []
  const periodThumb = period => period.image || items.find(p => p.period?.slug === period.slug)?.image
  const clearAll = () => { setTerm(''); setParams(new URLSearchParams(demo.allowed && !demo.enabled ? 'visualizacao=real' : ''), { replace: true }) }

  return (
    <main id="conteudo" tabIndex="-1" className="page shell pp-page">
      <ModelPill demo={demo} />
      <header className="page-intro taxonomy-intro">
        <Breadcrumbs items={[{ label: 'Enciclopédia' }, { label: 'Personagens históricos', current: true }]} />
        <span className="eyebrow">PERSONAGENS HISTÓRICOS</span><h1>Personagens históricos</h1><p className="lead">Conheça trajetórias, ideias e legados que atravessam os séculos.</p><i className="taxonomy-rule" aria-hidden="true" />
      </header>

      <form className="pp-search" role="search" onSubmit={event => { event.preventDefault(); update({ q: term.trim() }) }}>
        <Search size={20} aria-hidden="true" /><label className="sr-only" htmlFor="pp-q">Pesquisar personagens</label>
        <input id="pp-q" type="search" placeholder="Pesquisar por nome, período ou área de atuação" value={term} onChange={event => setTerm(event.target.value)} />
        {term && <button type="button" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); update({ q: '' }) }}><X size={16} /></button>}
      </form>
      <div className="pp-filters">
        <label className="pp-filter"><span className="sr-only">Período</span><select value={periodo} onChange={event => update({ periodo: event.target.value })}><option value="">Todos os períodos</option>{periods.map(p => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select></label>
        <label className="pp-filter"><span className="sr-only">Área de atuação</span><select value={area} onChange={event => update({ area: event.target.value })}><option value="">Área de atuação</option>{areas.map(a => <option key={a.slug} value={a.slug}>{a.name}</option>)}</select></label>
        <button type="button" className={`pp-filter ${ordem ? 'is-active' : ''}`} aria-pressed={Boolean(ordem)} onClick={() => update({ ordem: ordem ? '' : 'alfabetica' })}><ArrowDownAZ size={16} aria-hidden="true" /> Ordem alfabética</button>
        {gridMode && <button type="button" className="pp-filter pp-clear" onClick={clearAll}><FilterX size={15} aria-hidden="true" /> Limpar filtros</button>}
      </div>

      {status === 'loading' && <LoadingBlock label="Carregando personagens…" />}
      {status === 'error' && <ErrorBlock onRetry={res.retry} title="Não foi possível carregar os personagens" />}
      {ready && count === 0 && (gridMode
        ? <EmptyState title="Nenhum personagem encontrado">Ajuste a pesquisa ou os filtros para ampliar a busca.</EmptyState>
        : <EmptyState title="Nenhum personagem publicado ainda">Os perfis enciclopédicos serão publicados aqui com fontes verificadas.</EmptyState>)}

      {ready && featured && <>
        <div className="pp-top">
          <article className="pp-featured">
            <div className="pp-featured-body">
              <span className="eyebrow">PERSONAGEM EM DESTAQUE</span>
              <h2>{featured.name}</h2>
              {featured.summary && <p>{featured.summary}</p>}
              <Link className="pp-btn" to={featured.url}>Conhecer personagem</Link>
            </div>
            <span className="pp-featured-media"><Portrait image={featured.image} eager sizes="(max-width: 900px) 100vw, 560px" /></span>
          </article>
          {periods.length > 0 && <aside className="pp-periods" aria-labelledby="pp-periods-title">
            <h2 id="pp-periods-title">Explore por período</h2>
            <ul>{periods.slice(0, 5).map(p => <li key={p.slug}><Link to={`/personagens?periodo=${p.slug}${demo.allowed && !demo.enabled ? '&visualizacao=real' : ''}`}>
              <span className="pp-periods-media"><Portrait image={periodThumb(p)} sizes="140px" /></span>
              <span><small>{p.eyebrow}</small><b>{p.name}</b></span>
            </Link></li>)}</ul>
          </aside>}
        </div>
        <AdSlot ad={plan['characters-01']} />
        {others.length > 0 && <section className="pp-others" aria-labelledby="pp-others-title">
          <div className="pp-section-head"><h2 id="pp-others-title">Conheça outros personagens</h2>{count > 1 && <Link to={`/personagens?ver=todos${demo.allowed && !demo.enabled ? '&visualizacao=real' : ''}`}>Ver todos <ChevronRight size={16} aria-hidden="true" /></Link>}</div>
          <CardCarousel items={others} getKey={p => p.id} label="Conheça outros personagens" perView={{ desktop: 3, tablet: 2, mobile: 1 }} renderItem={p => <PersonCardH person={p} />} />
        </section>}
      </>}

      {ready && gridMode && count > 0 && <section className="pp-results" aria-label="Resultados">
        <p className="pp-count" aria-live="polite">{count} {count === 1 ? 'personagem' : 'personagens'}{q || periodo || area ? (count === 1 ? ' encontrado' : ' encontrados') : ''}</p>
        <div className={`pp-grid ${status === 'refreshing' ? 'is-refreshing' : ''}`}>{items.map(p => <PersonCardH key={p.id} person={p} />)}</div>
        {items.length >= 6 && <AdSlot ad={plan['characters-02']} />}
        <Pager page={page} count={count} pageSize={PAGE_SIZE} onPage={target => setParams(withChanges({ page: target > 1 ? String(target) : '' }, { keepPage: true }))} noun={['personagem', 'personagens']} />
      </section>}
    </main>
  )
}

// ---------------------------------------------------------------- /personagens/:slug (PDF p. 2)
export function PersonPage() {
  const { slug } = useParams()
  const demo = usePeopleDemo()
  const demoPerson = useMemo(() => demo.mod?.demoPerson(slug) || null, [demo.mod, slug])
  const res = useResource(demo.pending || demoPerson ? null : `/people/${slug}/`)
  const person = demoPerson || res.data
  const ads = usePageAds(!demoPerson)
  const { plan } = useAdPlan(ads, { 'characters-03': person ? 12 : 0 }, { page: 'characters' })
  useDocumentMeta({ title: person?.seo_title || person?.name || 'Personagens históricos', description: person?.seo_description || person?.summary || 'Perfil enciclopédico do Lógos & História.', type: 'article', ...(person?.image?.url ? { image: person.image.url } : {}) })

  if (!demoPerson && res.status === 'error' && res.error?.status === 404) return <NotFoundPage />
  return (
    <main id="conteudo" tabIndex="-1" className="page pp-person">
      <ModelPill demo={demo} />
      {!person && (demo.pending || res.status === 'loading') && <div className="shell"><LoadingBlock label="Carregando perfil…" /></div>}
      {!person && res.status === 'error' && <div className="shell"><ErrorBlock onRetry={res.retry} title="Não foi possível carregar o perfil" /></div>}
      {person && <PersonProfile person={person} ad={<AdSlot ad={plan['characters-03']} />} />}
    </main>
  )
}
