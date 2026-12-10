import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, ExternalLink, History } from 'lucide-react'
import { timelineHref } from '../lib/timeline'
import { track } from '../lib/analytics'
import { publicPage } from '../lib/analyticsRules'
import { Breadcrumbs } from './Breadcrumbs'
import { BookShelf } from './BookCard'
import { enhanceRichHtml } from '../lib/richHtml'

/** Personagens históricos · peças públicas compartilhadas (página, listagem, Home e pré-visualização do painel). */
export const lifespan = person => [person?.birth?.label, person?.death?.label].filter(Boolean).join(' – ')

export function Portrait({ image, sizes = '400px', eager = false, className = '' }) {
  if (!image?.url) return <span className={`pp-noimg ${className}`} aria-hidden="true">LH</span>
  return <img className={className} src={image.url} srcSet={image.srcset || undefined} sizes={sizes} alt={image.alt || ''} width={image.width || undefined} height={image.height || undefined} loading={eager ? 'eager' : 'lazy'} decoding="async" />
}

/** Cartão escuro horizontal (PDF p. 1, “Conheça outros personagens”): retrato à esquerda, período, nome e “Conhecer”. */
export function PersonCardH({ person }) {
  return (
    <Link to={person.url} className="pp-hcard" aria-label={`Conhecer ${person.name}`}>
      <span className="pp-hcard-media"><Portrait image={person.image} sizes="(max-width: 600px) 45vw, 300px" /></span>
      <span className="pp-hcard-body">
        {person.period && <small>{person.period.name}</small>}
        <b>{person.name}</b>
        <em>Conhecer <ChevronRight size={15} aria-hidden="true" /></em>
      </span>
    </Link>
  )
}

const SECTIONS = [
  ['biography', 'Biografia', 'biografia'],
  ['historical_context', 'Contexto histórico', 'contexto-historico'],
  ['thought', 'Pensamento', 'pensamento'],
  ['contributions', 'Principais contribuições', 'contribuicoes'],
  ['works', 'Obras', 'obras'],
  ['legacy', 'Legado', 'legado'],
]
const filled = html => (html || '').replace(/<[^>]+>/g, '').trim().length > 0

export function Share({ name }) {
  const [done, setDone] = useState(false)
  const share = async () => {
    const url = window.location.href
    try {
      if (navigator.share) await navigator.share({ title: `${name} | Lógos & História`, url })
      else { await navigator.clipboard.writeText(url); setDone(true); window.setTimeout(() => setDone(false), 2500) }
      track('share', { method: navigator.share ? 'dispositivo' : 'copiar_link', content_type: 'personagem', item_id: publicPage(window.location.pathname)?.slug })
    } catch { /* compartilhamento cancelado */ }
  }
  return <button type="button" className="pp-share" onClick={share}>{done ? 'Link copiado' : 'Compartilhar'} <ChevronRight size={15} aria-hidden="true" /></button>
}

export function References({ items }) {
  return <ol className="pp-refs">{items.map(ref => <li key={`${ref.id}-${ref.text}`}>{ref.text}{ref.url && <> <a href={ref.url} target="_blank" rel="noopener noreferrer">Acessar <ExternalLink size={12} aria-hidden="true" /></a></>}{ref.note && <small>{ref.note}</small>}</li>)}</ol>
}

/** Conteúdo do perfil (PDF p. 2): ficha lateral + retrato, seções preenchidas, fontes, leituras e relações. */
export function PersonProfile({ person, ad = null, preview = false }) {
  const sections = SECTIONS.filter(([key]) => filled(person[key]))
  const refs = person.references || { cited: [], primary: [], further: [] }
  const hasSources = refs.cited.length > 0 || refs.primary.length > 0
  const hasFurther = refs.further.length > 0 || person.books?.length > 0
  const related = [
    ...(person.people || []).map(p => ({ key: `p${p.id}`, kind: 'Personagem', title: p.name, to: p.url, image: p.image })),
    ...(person.events || []).map(e => ({ key: `e${e.id}`, kind: 'Evento', title: e.title, to: e.url, image: e.image })),
    ...(person.documents || []).map(d => ({ key: `d${d.id}`, kind: d.type?.name || 'Documento', title: d.title, to: d.url, image: d.image })), // Etapa E: recíproca
    ...(person.articles || []).map(a => ({ key: `a${a.id}`, kind: 'Artigo', title: a.title, to: `/artigos/${a.slug}`, image: a.cover_image })),
    ...(person.themes || []).map(t => ({ key: `t${t.id}`, kind: 'Tema', title: t.name, to: `/artigos?tema=${t.slug}`, image: t.cover_image })),
  ]
  const index = [...sections.map(([, label, id]) => [label, id]), ...(hasSources ? [['Fontes', 'fontes']] : []), ...(hasFurther ? [['Leituras complementares', 'leituras']] : []), ...(related.length ? [['Continue explorando', 'continue-explorando']] : [])]
  const dates = lifespan(person)
  const caption = [person.image_kind_label, person.image?.credit].filter(Boolean).join(' · ')
  const go = id => event => { event.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }

  return (
    <div className="pp-detail shell">
      <header className="page-intro taxonomy-intro">
        <Breadcrumbs items={[{ label: 'Enciclopédia' }, { label: 'Personagens históricos', to: '/personagens' }, { label: person.name, current: true }]} />
        <span className="eyebrow">PERSONAGENS HISTÓRICOS</span><h1>{person.name}</h1><p className="lead">Vida, pensamento e legado · perfil enciclopédico</p><i className="taxonomy-rule" aria-hidden="true" />
      </header>
      <div className="pp-layout">
        <aside className="pp-side" aria-label="Ficha de consulta">
          <span className="pp-side-title">FICHA DE CONSULTA</span>
          <dl>
            {person.period && <div><dt>Período</dt><dd>{preview ? person.period.name : <Link to={`/personagens?periodo=${person.period.slug}`}>{person.period.name}</Link>}</dd></div>}
            {person.areas?.length > 0 && <div><dt>{person.areas.length > 1 ? 'Áreas' : 'Área'}</dt><dd>{person.areas.join(' · ')}</dd></div>}
            {dates && <div><dt>Datas</dt><dd>{dates}</dd></div>}
            {(person.birth_place || person.death_place) && <div><dt>Lugares</dt><dd>{[person.birth_place && `Nasc.: ${person.birth_place}`, person.death_place && `Falec.: ${person.death_place}`].filter(Boolean).join(' · ')}</dd></div>}
            {person.geographic_context && <div><dt>Contexto geográfico</dt><dd>{person.geographic_context}</dd></div>}
            {person.alternative_names?.length > 0 && <div><dt>Também conhecido como</dt><dd>{person.alternative_names.join(' · ')}</dd></div>}
          </dl>
          {index.length > 0 && <nav className="pp-index" aria-label="Nesta página"><span className="pp-side-title">NESTA PÁGINA</span><ul>{index.map(([label, id]) => <li key={id}><a href={`#${id}`} onClick={go(id)}>{label}</a></li>)}</ul></nav>}
          {person.people?.length > 0 && <div className="pp-side-rel"><span className="pp-side-title">PERSONAGENS RELACIONADOS</span><ul>{person.people.map(p => <li key={p.id}><Link to={p.url}>{p.name}</Link></li>)}</ul></div>}
          {!preview && timelineHref('personagem', person.slug, 'timeline' in person ? person.timeline : person.birth || person.death) && <Link className="pp-timeline-link" to={timelineHref('personagem', person.slug, 'timeline' in person ? person.timeline : person.birth || person.death)}><History size={15} aria-hidden="true" /> Ver na linha do tempo</Link>}
          {!preview && <Share name={person.name} />}
        </aside>
        <div className="pp-main">
          <figure className="pp-hero">
            <span className="pp-hero-media"><Portrait image={person.image} eager sizes="(max-width: 900px) 100vw, 540px" /></span>
            <figcaption className="pp-hero-body"><span className="eyebrow">PERFIL ENCICLOPÉDICO</span><h2>{person.name}</h2>{person.summary && <p>{person.summary}</p>}</figcaption>
          </figure>
          {caption && person.image?.url && <p className="pp-caption">{caption}</p>}
          {sections.map(([key, label, id]) => <section key={key} className="pp-section" aria-labelledby={id}><h2 id={id}>{label}</h2><div className="prose pp-prose" dangerouslySetInnerHTML={{ __html: enhanceRichHtml(person[key]).html }} /></section>)}
          {hasSources && <section className="pp-section" aria-labelledby="fontes"><h2 id="fontes">Fontes</h2>
            {refs.cited.length > 0 && <><h3>Fontes citadas</h3><References items={refs.cited} /></>}
            {refs.primary.length > 0 && <><h3>Fontes primárias consultadas</h3><References items={refs.primary} /></>}
          </section>}
          {hasFurther && <section className="pp-section" aria-labelledby="leituras"><h2 id="leituras">Leituras complementares</h2>
            {refs.further.length > 0 && <References items={refs.further} />}
            <BookShelf books={person.books} eyebrow="LIVROS RECOMENDADOS" title="Para aprofundar" desc="Indicações da curadoria para ir além deste perfil. Não fazem parte das fontes citadas." />
          </section>}
          {ad}
          {related.length > 0 && <section className="pp-section pp-continue" aria-labelledby="continue-explorando">
            <div className="pp-continue-head"><h2 id="continue-explorando">Continue explorando</h2></div>
            <ul>{related.map(item => <li key={item.key}><Link to={item.to}><span className="pp-continue-media"><Portrait image={item.image} sizes="150px" /></span><span><small>{item.kind}</small><b>{item.title}</b></span></Link></li>)}</ul>
          </section>}
        </div>
      </div>
    </div>
  )
}
