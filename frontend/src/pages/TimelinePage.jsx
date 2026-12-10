import { useEffect, useRef, useState } from 'react'
import { adsUrl } from '../lib/adApi'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarRange, ChevronLeft, ChevronRight, FilterX, Search, X } from 'lucide-react'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { AffiliateNotice, BookCard } from '../components/BookCard'
import { AdSlot, EmptyState } from '../components/Editorial'
import { ErrorBlock, LoadingBlock } from '../components/DataState'
import { Pager } from '../components/Pager'
import { Portrait } from '../components/PersonProfile'
import { useAdPlan } from '../hooks/useAdPlan'
import { useDebounced } from '../hooks/useDebounced'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useResource } from '../hooks/useResource'
import { liveParam, readPage, withChanges } from '../lib/pagination'
import { useTimelineDemo } from '../lib/peopleDemo'
import { centuryLabel, decadeLabel, groupByDate, millenniumLabel, millenniumOf, neighbors, yearLabel } from '../lib/timeline'
import { ModelPill } from './PeoplePage'
import banner from '../assets/timeline/linha-do-tempo-banner.webp'

const PAGE_SIZE = 20
const NO_ADS = []
const KEYS = ['q', 'periodo', 'tipo', 'area', 'seculo', 'de', 'ate', 'ordem']
const listOf = data => (Array.isArray(data) ? data : data?.results ?? [])
const signed = value => { const n = parseInt(value, 10); return Number.isFinite(n) && n !== 0 ? String(n) : '' }

/** Marco da cronologia: imagem, tipo, título, breve descrição, data (aproximação e intervalo explícitos) e aprofundamento. */
function TimelineCard({ item, focus, preview = false }) {
  const ref = useRef(null)
  const Wrap = preview ? 'span' : Link
  useEffect(() => {
    if (focus && ref.current) ref.current.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [focus])
  const notes = [item.date?.approx && 'data aproximada', item.date?.interval && item.date.range && `intervalo: ${item.date.range}`].filter(Boolean)
  return (
    <Wrap ref={ref} {...(preview ? {} : { to: item.url })} className={`tl-card${item.featured ? ' is-featured' : ''}${focus ? ' is-focus' : ''}`} aria-label={`${item.type_label}: ${item.title}${item.date?.range ? ` (${item.date.range})` : ''}`}>
      <span className="tl-card-media"><Portrait image={item.image} sizes="120px" /></span>
      <span className="tl-card-body">
        <small>{item.type_label}{item.period ? ` · ${item.period.name}` : ''}{item.authorized === false && <em className="tl-card-pending"> · ainda não autorizado</em>}</small>
        <b>{item.title}</b>
        {item.summary && <span className="tl-card-summary">{item.summary}</span>}
        {notes.length > 0 && <span className="tl-card-date">{notes.join(' · ')}</span>}
      </span>
      <ChevronRight className="tl-card-go" size={18} aria-hidden="true" />
    </Wrap>
  )
}

/** Cronologia vertical (site e pré-visualização do painel). Cada marco tem chave própria: o mesmo personagem pode
 * aparecer duas vezes (nascimento e falecimento); o foco vindo de “Ver na linha do tempo” vai só para o primeiro. */
export function TimelineList({ items, foco = '', refreshing = false, preview = false }) {
  const groups = groupByDate(items)
  const target = items.find(i => foco === `${i.type === 'person' ? 'personagem' : 'evento'}-${i.slug}`)
  return (
    <ol className={`tl-list ${refreshing ? 'is-refreshing' : ''}`}>
      {groups.map((group, index) => (
        <li key={`${group.label}-${index}`} className={`tl-group${group.items.some(i => i.featured) ? ' is-featured' : ''}`}>
          <span className="tl-when">{group.label}{group.items.length > 1 && <small>{group.items.length} marcos</small>}</span>
          <span className="tl-dot" aria-hidden="true" />
          <ul>{group.items.map(item => <li key={item.entry ?? `${item.type}-${item.id}`}><TimelineCard item={item} focus={item === target} preview={preview} /></li>)}</ul>
        </li>
      ))}
    </ol>
  )
}

function SideItem({ eyebrow, title, to, image, soon }) {
  const body = <><span className="pp-periods-media"><Portrait image={image} sizes="140px" /></span><span><small>{eyebrow}</small><b>{title}</b>{soon && <em className="ev-soon">Em breve</em>}</span></>
  return <li>{to ? <Link to={to}>{body}</Link> : <span className="ev-connection is-soon" aria-disabled="true">{body}</span>}</li>
}

// ---------------------------------------------------------------- /linha-do-tempo (PDF p. 5)
export function TimelinePage() {
  useDocumentMeta({ title: 'Linha do tempo', description: 'Uma jornada cronológica pelos acontecimentos e personagens da História.' })
  const demo = useTimelineDemo()
  const [params, setParams] = useSearchParams()
  const f = Object.fromEntries(KEYS.map(k => [k, params.get(k) || '']))
  f.ordem = f.ordem === 'recentes' ? 'recentes' : ''
  const foco = params.get('foco') || ''
  const page = readPage(params.get('page'))
  const [term, setTerm] = useState(f.q)
  const [datesOpen, setDatesOpen] = useState(Boolean(f.de || f.ate))
  const [range, setRange] = useState({ de: f.de, ate: f.ate })
  const debounced = useDebounced(term)
  const update = changes => setParams(withChanges(changes), { replace: true })
  useEffect(() => { if (debounced.trim() !== liveParam('q')) update({ q: debounced.trim() }) }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTerm(current => (current.trim() === f.q ? current : f.q)) }, [f.q])
  useEffect(() => { setRange({ de: f.de, ate: f.ate }) }, [f.de, f.ate])

  const filtered = Object.fromEntries(Object.entries(f).filter(([, v]) => v))
  const query = new URLSearchParams({ ...filtered, ...(page > 1 ? { page } : {}), page_size: PAGE_SIZE }).toString()
  const scaleQuery = new URLSearchParams(Object.fromEntries(Object.entries(filtered).filter(([k]) => !['de', 'ate', 'ordem'].includes(k)))).toString()
  const real = !demo.enabled
  const res = useResource(real ? `/timeline/?${query}` : null, { keepPrevious: true })
  const scaleRes = useResource(real ? `/timeline/scale/${scaleQuery ? `?${scaleQuery}` : ''}` : null, { keepPrevious: true })
  const kindsRes = useResource(real ? '/events/kinds/' : null)
  const data = demo.mod ? demo.mod.demoTimeline(f) : res.data
  const scale = demo.mod ? demo.mod.demoScale(f.seculo) : scaleRes.data
  const status = demo.enabled ? (demo.mod ? 'success' : 'loading') : res.status
  const ready = status === 'success' || status === 'refreshing'
  const items = data?.results ?? []
  const count = data?.count ?? 0
  const related = data?.related || {}
  const keep = demo.allowed && !demo.enabled ? { visualizacao: 'real' } : {}
  const filtering = KEYS.some(k => f[k])

  const kinds = demo.mod ? demo.mod.DEMO_TIMELINE_KINDS : listOf(kindsRes.data).filter(k => k.count > 0)
  const periods = scale?.periods || []
  // Navegação por períodos (PDF p. 5): períodos históricos cadastrados; no modelo, as faixas do esboço.
  const eras = demo.mod ? demo.mod.DEMO_ERAS : periods.map(p => ({ key: p.slug, label: p.name, params: { periodo: p.slug }, count: p.count }))
  const eraActive = era => Object.entries(era.params).every(([k, v]) => f[k] === v) && ['periodo', 'de', 'ate'].every(k => (era.params[k] || '') === f[k])
  const centuries = scale?.centuries || []
  const { prev, next } = neighbors(centuries, f.seculo)
  const millennia = [...new Set(centuries.map(c => millenniumOf(c.century)))]
  const decades = f.seculo ? scale?.decades || [] : []

  const ads = useResource(adsUrl('timeline'))
  const { plan } = useAdPlan(Array.isArray(ads.data) ? ads.data : NO_ADS, { 'timeline-01': ready ? items.length : 0 }, { page: 'timeline', units: ready ? items.length : 0 })

  const goCentury = c => update({ seculo: c ? String(c) : '', de: '', ate: '', periodo: '' })
  const goEra = era => update({ periodo: '', de: '', ate: '', seculo: '', ...(eraActive(era) ? {} : era.params) })
  const applyRange = event => { event.preventDefault(); update({ de: signed(range.de), ate: signed(range.ate), seculo: '' }) }
  const clearAll = () => { setTerm(''); setRange({ de: '', ate: '' }); setParams(new URLSearchParams(keep), { replace: true }) }
  const sideBlocks = [
    ...(related.people || []).map(p => ({ key: `p${p.id}`, eyebrow: 'PERSONAGEM', title: p.name, to: p.url, image: p.image })),
    ...(related.events || []).map(e => ({ key: `e${e.id}`, eyebrow: 'EVENTO', title: e.title, to: e.url, image: e.image })),
    ...(related.articles || []).map(a => ({ key: `a${a.id}`, eyebrow: 'ARTIGO', title: a.title, to: a.url, image: a.cover_image })),
    ...(related.future || []).map(x => ({ key: `f${x.key}`, eyebrow: 'FONTES', title: x.title, image: x.image, to: x.to, soon: !x.to })),
  ]
  const books = related.books || []

  return (
    <main id="conteudo" tabIndex="-1" className="page shell pp-page tl-page">
      <ModelPill demo={demo} />
      <header className="page-intro taxonomy-intro">
        <Breadcrumbs items={[{ label: 'Enciclopédia' }, { label: 'Linha do tempo', current: true }]} />
        <span className="eyebrow">LINHA DO TEMPO</span><h1>Linha do tempo</h1><p className="lead">Uma jornada cronológica pelos acontecimentos e personagens da História.</p><i className="taxonomy-rule" aria-hidden="true" />
      </header>

      <form className="pp-search" role="search" onSubmit={event => { event.preventDefault(); update({ q: term.trim() }) }}>
        <Search size={20} aria-hidden="true" /><label className="sr-only" htmlFor="tl-q">Pesquisar na linha do tempo</label>
        <input id="tl-q" type="search" placeholder="Pesquisar eventos, personagens ou palavras-chave" value={term} onChange={event => setTerm(event.target.value)} />
        {term && <button type="button" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); update({ q: '' }) }}><X size={16} /></button>}
      </form>
      <div className="pp-filters">
        {periods.length > 0 && <label className="pp-filter"><span className="sr-only">Período</span><select value={f.periodo} onChange={event => update({ periodo: event.target.value })}><option value="">Todos os períodos</option>{periods.map(p => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select></label>}
        <label className="pp-filter"><span className="sr-only">Tipo</span><select value={f.tipo} onChange={event => update({ tipo: event.target.value })}><option value="">Todos os tipos</option><option value="personagem">Personagens</option><option value="nascimento">Nascimentos</option><option value="falecimento">Falecimentos</option>{kinds.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select></label>
        <button type="button" className={`pp-filter ${f.de || f.ate ? 'is-active' : ''}`} aria-expanded={datesOpen} aria-controls="tl-dates" onClick={() => setDatesOpen(open => !open)}><CalendarRange size={15} aria-hidden="true" /> Filtrar datas</button>
        <button type="button" className={`pp-filter tl-order ${f.ordem ? '' : 'is-dark'}`} aria-pressed={!f.ordem} onClick={() => update({ ordem: f.ordem ? '' : 'recentes' })} title={f.ordem ? 'Mostrar do mais antigo ao mais recente' : 'Mostrar do mais recente ao mais antigo'}>{f.ordem ? 'Mais recentes primeiro' : 'Lista cronológica'}</button>
        {filtering && <button type="button" className="pp-filter pp-clear" onClick={clearAll}><FilterX size={15} aria-hidden="true" /> Limpar filtros</button>}
      </div>
      {datesOpen && <form id="tl-dates" className="tl-dates" onSubmit={applyRange} aria-label="Filtrar por intervalo de anos">
        <label>De <input type="number" inputMode="numeric" value={range.de} onChange={event => setRange(r => ({ ...r, de: event.target.value }))} placeholder="ex.: -50" aria-describedby="tl-dates-hint" /></label>
        <label>Até <input type="number" inputMode="numeric" value={range.ate} onChange={event => setRange(r => ({ ...r, ate: event.target.value }))} placeholder="ex.: 1600" aria-describedby="tl-dates-hint" /></label>
        <button type="submit" className="pp-btn">Aplicar</button>
        <small id="tl-dates-hint">Anos negativos indicam a.C. (−50 = 50 a.C.). Não existe ano zero. Datas por século ou aproximadas entram quando o intervalo as alcança.</small>
      </form>}

      <section className="tl-banner" aria-labelledby="tl-banner-title">
        <img src={banner} alt="" width="1512" height="181" decoding="async" />
        <div><span className="eyebrow">A HISTÓRIA EM PERSPECTIVA</span><h2 id="tl-banner-title">Da Antiguidade à modernidade</h2><p>Selecione um período para explorar acontecimentos e conexões.</p></div>
      </section>
      {eras.length > 0 && <nav className="tl-eras" aria-label="Navegar por período">{eras.map(era => (
        <button key={era.key} type="button" className={eraActive(era) ? 'is-active' : ''} aria-pressed={eraActive(era)} disabled={!era.count && !eraActive(era)} onClick={() => goEra(era)} title={era.count ? `${era.count} ${era.count === 1 ? 'marco' : 'marcos'}` : 'Ainda sem marcos publicados'}>{era.label}</button>
      ))}</nav>}

      <div className="tl-layout">
        <section className="tl-main" aria-labelledby="tl-title">
          <div className="pp-section-head"><h2 id="tl-title">Cronologia dos acontecimentos</h2>{ready && <span className="tl-count" aria-live="polite">{count} {count === 1 ? 'marco' : 'marcos'}{filtering ? (count === 1 ? ' encontrado' : ' encontrados') : ''}</span>}</div>
          {centuries.length > 0 && <nav className="tl-scale" aria-label="Navegar por séculos">
            <button type="button" onClick={() => goCentury(prev)} disabled={!f.seculo || prev === null} aria-label={prev !== null && f.seculo ? `Século anterior: ${centuryLabel(prev)}` : 'Século anterior'}><ChevronLeft size={16} aria-hidden="true" /></button>
            <label><span className="sr-only">Século</span><select value={f.seculo} onChange={event => goCentury(Number(event.target.value) || null)}>
              <option value="">Todos os séculos</option>
              {millennia.length > 1 ? millennia.map(m => <optgroup key={m} label={millenniumLabel(m)}>{centuries.filter(c => millenniumOf(c.century) === m).map(c => <option key={c.century} value={c.century}>{centuryLabel(c.century)} ({c.count})</option>)}</optgroup>)
                : centuries.map(c => <option key={c.century} value={c.century}>{centuryLabel(c.century)} ({c.count})</option>)}
            </select></label>
            <button type="button" onClick={() => goCentury(next)} disabled={next === null} aria-label={next !== null ? `Próximo século: ${centuryLabel(next)}` : 'Próximo século'}><ChevronRight size={16} aria-hidden="true" /></button>
            {decades.length > 1 && <ul className="tl-decades" aria-label="Décadas do século">{decades.map(d => {
              const active = f.de === String(d.decade < 0 ? d.decade - 9 : d.decade) && f.ate === String(d.decade < 0 ? d.decade : d.decade + 9)
              return <li key={d.decade}><button type="button" className={active ? 'is-active' : ''} aria-pressed={active} onClick={() => update(active ? { de: '', ate: '' } : { de: String(d.decade < 0 ? d.decade - 9 : Math.max(1, d.decade)), ate: String(d.decade < 0 ? d.decade : d.decade + 9) })}>{decadeLabel(d.decade)}</button></li>
            })}</ul>}
          </nav>}
          {(f.de || f.ate) && <p className="tl-range-note">Intervalo: {f.de ? yearLabel(Number(f.de)) : 'início'} – {f.ate ? yearLabel(Number(f.ate)) : 'hoje'}</p>}

          {status === 'loading' && <LoadingBlock label="Carregando a linha do tempo…" />}
          {status === 'error' && <ErrorBlock onRetry={res.retry} title="Não foi possível carregar a linha do tempo" />}
          {ready && count === 0 && (filtering
            ? <EmptyState title="Nenhum marco encontrado">Ajuste a pesquisa, o período ou o intervalo de datas.</EmptyState>
            : <EmptyState title="A linha do tempo ainda não tem marcos publicados">Ela é formada pelos eventos e personagens publicados com datas verificadas.</EmptyState>)}
          {ready && count > 0 && <TimelineList items={items} foco={foco} refreshing={status === 'refreshing'} />}
          {ready && items.length >= 6 && <AdSlot ad={plan['timeline-01']} />}
          {ready && count > PAGE_SIZE && <Pager page={page} count={count} pageSize={PAGE_SIZE} onPage={target => setParams(withChanges({ page: target > 1 ? String(target) : '' }, { keepPage: true }))} noun={['marco', 'marcos']} />}
          {scale?.undated > 0 && <p className="tl-undated">{scale.undated} {scale.undated === 1 ? 'registro publicado não aparece' : 'registros publicados não aparecem'} na cronologia por não ter data conhecida.</p>}
        </section>

        {(sideBlocks.length > 0 || books.length > 0) && <aside className="tl-side" aria-label="Explore também">
          {sideBlocks.length > 0 && <div className="pp-periods ev-connections"><h2>Explore também</h2><ul>{sideBlocks.map(b => <SideItem key={b.key} {...b} />)}</ul></div>}
          {books.length > 0 && <section className="tl-books" aria-labelledby="tl-books-title"><h2 id="tl-books-title">Leituras complementares</h2>
            <div className="book-side-list">{books.map(book => <BookCard key={book.id} book={book} variant="compact" />)}</div>
            <AffiliateNotice />
          </section>}
        </aside>}
      </div>
    </main>
  )
}
