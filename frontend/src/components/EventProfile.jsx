import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, History, Minus, Plus } from 'lucide-react'
import { timelineHref } from '../lib/timeline'
import { Breadcrumbs } from './Breadcrumbs'
import { BookShelf } from './BookCard'
import { Portrait, References, Share } from './PersonProfile'
import { groupRelations, hasText } from '../lib/encyclopedia'
import { enhanceRichHtml } from '../lib/richHtml'

/** Eventos históricos · peças públicas compartilhadas (listagem, detalhe, Home e pré-visualização do painel). */

/** Cartão vertical (PDF p. 3, “Acontecimentos para explorar”): imagem panorâmica, período, título, datas e “Conhecer evento”. */
export function EventCard({ event }) {
  return (
    <Link to={event.url} className="ev-card" aria-label={`Conhecer evento: ${event.title}`}>
      <span className="ev-card-media"><Portrait image={event.image} sizes="(max-width: 760px) 100vw, 380px" /></span>
      <span className="ev-card-body">
        {event.period && <small>{event.period.eyebrow || event.period.name}</small>}
        <b>{event.title}</b>
        {event.range && <span className="ev-card-range">{event.range}</span>}
        <em>Conhecer evento <ChevronRight size={15} aria-hidden="true" /></em>
      </span>
    </Link>
  )
}

const SECTIONS = [
  ['historical_context', 'Contexto histórico', 'contexto'],
  ['causes', 'Causas', 'causas'],
  ['development', 'Desenvolvimento', 'desenvolvimento'],
  ['consequences', 'Consequências', 'consequencias'],
  ['significance', 'Relevância histórica', 'relevancia'],
]
const SIZES = [0.94, 1, 1.08, 1.16]

/** Conteúdo do evento (PDF p. 4): ficha lateral, imagem panorâmica, seções preenchidas, personagens, relações, fontes e leituras. */
export function EventProfile({ event, ad = null, preview = false }) {
  const [size, setSize] = useState(1)
  const sections = SECTIONS.filter(([key]) => hasText(event[key]))
  const refs = event.references || { cited: [], primary: [], further: [] }
  const people = event.people || []
  const groups = groupRelations(event.events || [])
  const hasSources = refs.cited.length > 0 || refs.primary.length > 0
  const hasFurther = refs.further.length > 0 || event.books?.length > 0
  const related = [
    ...(event.articles || []).map(a => ({ key: `a${a.id}`, kind: 'Artigo', title: a.title, to: `/artigos/${a.slug}`, image: a.cover_image })),
    ...(event.themes || []).map(t => ({ key: `t${t.id}`, kind: 'Tema', title: t.name, to: `/artigos?tema=${t.slug}`, image: t.cover_image })),
    ...(event.documents || []).map(d => ({ key: `d${d.id}`, kind: d.type?.name || 'Documento', title: d.title, to: d.url, image: d.image })), // Etapa E: recíproca
    ...(event.future || []).map(f => ({ ...f, soon: !f.to })), // módulos ainda sem página aparecem “Em breve”; os implantados têm link
  ]
  const index = [
    ...sections.map(([, label, id]) => [label, id]),
    ...(people.length ? [['Personagens', 'personagens']] : []),
    ...(groups.length ? [['Eventos relacionados', 'eventos-relacionados']] : []),
    ...(hasSources ? [['Fontes', 'fontes']] : []),
    ...(hasFurther ? [['Leituras complementares', 'leituras']] : []),
    ...(related.length ? [['Continue explorando', 'continue-explorando']] : []),
  ]
  const place = [event.location, event.geographic_context].filter(Boolean).join(' · ')
  const classification = [event.kind_label, ...(event.areas || [])].filter(Boolean).join(' · ')
  const caption = [event.image_kind_label, event.image?.credit].filter(Boolean).join(' · ')
  const go = id => e => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }
  const step = delta => setSize(current => SIZES[Math.min(SIZES.length - 1, Math.max(0, SIZES.indexOf(current) + delta))])
  const link = (to, children) => (preview ? <span>{children}</span> : <Link to={to}>{children}</Link>)

  return (
    <div className="pp-detail ev-detail shell">
      <header className="page-intro taxonomy-intro">
        <Breadcrumbs items={[{ label: 'Enciclopédia' }, { label: 'Eventos históricos', to: '/eventos' }, { label: event.title, current: true }]} />
        <span className="eyebrow">EVENTOS HISTÓRICOS</span><h1>{event.title}</h1><p className="lead">Contexto, acontecimentos e consequências · ficha histórica</p><i className="taxonomy-rule" aria-hidden="true" />
      </header>
      <div className="pp-layout">
        <aside className="pp-side" aria-label="Ficha de consulta">
          <span className="pp-side-title">FICHA DE CONSULTA</span>
          <dl>
            {event.range && <div><dt>Data ou período</dt><dd>{event.range}</dd></div>}
            {event.period && <div><dt>Período histórico</dt><dd>{link(`/eventos?periodo=${event.period.slug}`, event.period.name)}</dd></div>}
            {place && <div><dt>Localização</dt><dd>{place}</dd></div>}
            {classification && <div><dt>Classificação</dt><dd>{classification}</dd></div>}
          </dl>
          {sections.length > 0 && <div className="ev-reading" role="group" aria-label="Recursos de leitura">
            <span className="pp-side-title">RECURSOS DE LEITURA</span>
            <div><span>Tamanho do texto</span>
              <button type="button" onClick={() => step(-1)} disabled={size === SIZES[0]} aria-label="Diminuir o texto"><Minus size={14} aria-hidden="true" /></button>
              <button type="button" onClick={() => step(1)} disabled={size === SIZES[SIZES.length - 1]} aria-label="Aumentar o texto"><Plus size={14} aria-hidden="true" /></button>
            </div>
          </div>}
          {index.length > 0 && <nav className="pp-index" aria-label="Nesta página"><span className="pp-side-title">NESTA PÁGINA</span><ul>{index.map(([label, id]) => <li key={id}><a href={`#${id}`} onClick={go(id)}>{label}</a></li>)}</ul></nav>}
          {(people.length > 0 || groups.length > 0) && <div className="pp-side-rel"><span className="pp-side-title">CONTEÚDOS RELACIONADOS</span><ul>
            {people.map(p => <li key={`p${p.id}`}>{link(p.url, p.name)}</li>)}
            {groups.flatMap(g => g.items).map(e => <li key={`e${e.id}`}>{link(e.url, e.title)}</li>)}
          </ul></div>}
          {!preview && timelineHref('evento', event.slug, 'timeline' in event ? event.timeline : event.start || event.end) && <Link className="pp-timeline-link" to={timelineHref('evento', event.slug, 'timeline' in event ? event.timeline : event.start || event.end)}><History size={15} aria-hidden="true" /> Ver na linha do tempo</Link>}
          {!preview && <Share name={event.title} />}
        </aside>
        <div className="pp-main ev-main" style={{ '--ev-text': size }}>
          <figure className="ev-hero">
            <span className="ev-hero-media"><Portrait image={event.image} eager sizes="(max-width: 1100px) 100vw, 880px" /></span>
            {!event.image?.url && <figcaption className="ev-hero-empty"><span className="eyebrow">FICHA HISTÓRICA</span><b>{event.title}</b></figcaption>}
          </figure>
          {caption && event.image?.url && <p className="pp-caption">{caption}</p>}
          {event.summary && <p className="ev-summary">{event.summary}</p>}
          {sections.map(([key, label, id]) => <section key={key} className="pp-section" aria-labelledby={id}><h2 id={id}>{label}</h2><div className="prose pp-prose ev-prose" dangerouslySetInnerHTML={{ __html: enhanceRichHtml(event[key]).html }} /></section>)}
          {people.length > 0 && <section className="pp-section" aria-labelledby="personagens"><h2 id="personagens">Personagens envolvidos</h2>
            <ul className="ev-people">{people.map(p => <li key={p.id}>{link(p.url, <><span className="ev-people-media"><Portrait image={p.image} sizes="120px" /></span><span><b>{p.name}</b>{p.role && <small>{p.role}</small>}</span></>)}</li>)}</ul>
          </section>}
          {groups.length > 0 && <section className="pp-section" aria-labelledby="eventos-relacionados"><h2 id="eventos-relacionados">Eventos relacionados</h2>
            {groups.map(g => <div key={g.kind} className="ev-group">{groups.length > 1 || g.kind !== 'related' ? <h3>{g.label}</h3> : null}
              <ul className="ev-rel">{g.items.map(e => <li key={e.id}>{link(e.url, <><span className="ev-rel-media"><Portrait image={e.image} sizes="160px" /></span><span><small>{e.range || e.period?.name}</small><b>{e.title}</b>{e.note && <em>{e.note}</em>}</span></>)}</li>)}</ul>
            </div>)}
          </section>}
          {hasSources && <section className="pp-section" aria-labelledby="fontes"><h2 id="fontes">Fontes</h2>
            {refs.cited.length > 0 && <><h3>Fontes citadas</h3><References items={refs.cited} /></>}
            {refs.primary.length > 0 && <><h3>Fontes primárias consultadas</h3><References items={refs.primary} /></>}
          </section>}
          {hasFurther && <section className="pp-section" aria-labelledby="leituras"><h2 id="leituras">Leituras complementares</h2>
            {refs.further.length > 0 && <References items={refs.further} />}
            <BookShelf books={event.books} eyebrow="LIVROS RECOMENDADOS" title="Para aprofundar" desc="Indicações da curadoria para ir além deste evento. Não fazem parte das fontes citadas." />
          </section>}
          {ad}
          {related.length > 0 && <section className="pp-section pp-continue" aria-labelledby="continue-explorando">
            <div className="pp-continue-head"><h2 id="continue-explorando">Continue explorando</h2></div>
            <ul>{related.map(item => {
              const body = <><span className="pp-continue-media"><Portrait image={item.image} sizes="150px" /></span><span><small>{item.kind}</small><b>{item.title}</b>{item.soon && <em className="ev-soon">Em breve</em>}</span></>
              return <li key={item.key}>{item.soon || preview ? <span className="pp-continue-item is-soon" aria-disabled={item.soon || undefined}>{body}</span> : <Link to={item.to}>{body}</Link>}</li>
            })}</ul>
          </section>}
        </div>
      </div>
    </div>
  )
}
