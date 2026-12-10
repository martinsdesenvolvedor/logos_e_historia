import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { Breadcrumbs } from './Breadcrumbs'
import { BookShelf } from './BookCard'
import { Portrait, References, Share } from './PersonProfile'
import { hasText } from '../lib/encyclopedia'
import { enhanceRichHtml } from '../lib/richHtml'

/** Glossário · peças públicas compartilhadas (listagem, detalhe, Home e pré-visualização do painel). */

/** Cartão compacto ilustrado (PDF p. 6, “Explore os conceitos”): imagem à esquerda, área, termo, definição e chamada. */
export function TermCard({ term, preview = false }) {
  const body = <>
    <span className="gl-card-media"><Portrait image={term.image} sizes="(max-width: 600px) 34vw, 190px" /></span>
    <span className="gl-card-body">
      <small>{term.areas?.[0] || 'Conceito'}</small>
      <b>{term.term}</b>
      {term.summary && <span className="gl-card-text">{term.summary}</span>}
      <em>Consultar conceito <ChevronRight size={15} aria-hidden="true" /></em>
    </span>
  </>
  return preview ? <span className="gl-card">{body}</span> : <Link to={term.url} className="gl-card" aria-label={`Consultar conceito: ${term.term}`}>{body}</Link>
}

const SECTIONS = [
  ['explanation', 'Explicação', 'explicacao'],
  ['etymology', 'Etimologia', 'etimologia'],
  ['context', 'Contexto histórico e teológico', 'contexto'],
  ['application', 'Aplicação', 'aplicacao'],
  ['examples', 'Exemplos', 'exemplos'],
]

/** Página do conceito (PDF p. 7): ficha lateral (quando há conteúdo para ela), imagem, definição em destaque e seções preenchidas. */
export function TermProfile({ term, ad = null, preview = false }) {
  const sections = SECTIONS.filter(([key]) => hasText(term[key]))
  const refs = term.references || { cited: [], primary: [], further: [] }
  const hasSources = refs.cited.length > 0 || refs.primary.length > 0
  const hasFurther = refs.further.length > 0 || term.books?.length > 0
  const terms = term.terms || []
  const people = term.people || []
  const events = term.events || []
  const continueItems = [
    ...(term.articles || []).map(a => ({ key: `a${a.id}`, kind: 'Estudo', title: a.title, to: `/artigos/${a.slug}`, image: a.cover_image })),
    ...(term.themes || []).map(t => ({ key: `t${t.id}`, kind: 'Tema', title: t.name, to: `/artigos?tema=${t.slug}`, image: t.cover_image })),
    ...(term.documents || []).map(d => ({ key: `d${d.id}`, kind: d.type?.name || 'Documento', title: d.title, to: d.url, image: d.image })), // Etapa E: recíproca
    ...(term.future || []).map(f => ({ ...f, soon: !f.to })), // modelo do ensaio: link para o módulo de documentos
  ]
  const index = [
    ['Definição', 'definicao'],
    ...sections.map(([, label, id]) => [label, id]),
    ...(terms.length ? [['Termos relacionados', 'termos-relacionados']] : []),
    ...(people.length || events.length ? [['Personagens e eventos', 'personagens-eventos']] : []),
    ...(hasSources ? [['Fontes', 'fontes']] : []),
    ...(hasFurther ? [['Leituras complementares', 'leituras']] : []),
    ...(continueItems.length ? [['Continue explorando', 'continue-explorando']] : []),
  ]
  const names = [...(term.alternative_names || []), ...(term.synonyms || [])]
  const facts = [
    term.areas?.length ? ['Área', term.areas.join(' · ')] : null,
    ['Tipo', 'Conceito'],
    names.length ? ['Também chamado', names.join(' · ')] : null,
    term.period ? ['Período', term.period.name] : null,
    terms.length ? ['Termos associados', terms.map(t => t.term).join(' · ')] : null,
  ].filter(Boolean)
  const withSide = index.length > 2 || facts.length > 2 // definições curtas não ganham uma coluna artificial
  const caption = [term.image_kind_label, term.image?.credit].filter(Boolean).join(' · ')
  const go = id => e => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }
  const link = (to, children) => (preview ? <span>{children}</span> : <Link to={to}>{children}</Link>)
  const lead = [term.areas?.[0] ? `Conceito · ${term.areas[0]}` : 'Conceito', sections.some(([k]) => k === 'application') ? 'definição e aplicação' : 'definição'].join(' · ')

  return (
    <div className="pp-detail gl-detail shell">
      <header className="page-intro taxonomy-intro">
        <Breadcrumbs items={[{ label: 'Enciclopédia' }, { label: 'Glossário', to: '/glossario' }, { label: term.term, current: true }]} />
        <span className="eyebrow">GLOSSÁRIO</span><h1>{term.term}</h1><p className="lead">{lead}</p><i className="taxonomy-rule" aria-hidden="true" />
      </header>
      <div className={withSide ? 'pp-layout' : 'gl-single'}>
        {withSide && <aside className="pp-side" aria-label="Ficha de consulta">
          <span className="pp-side-title">FICHA DE CONSULTA</span>
          <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          {index.length > 1 && <nav className="pp-index" aria-label="Nesta página"><span className="pp-side-title">NESTA PÁGINA</span><ul>{index.map(([label, id]) => <li key={id}><a href={`#${id}`} onClick={go(id)}>{label}</a></li>)}</ul></nav>}
          {!preview && <Share name={term.term} />}
        </aside>}
        <div className="pp-main gl-main">
          {term.image?.url && <figure className="ev-hero gl-hero"><span className="ev-hero-media"><Portrait image={term.image} eager sizes="(max-width: 1100px) 100vw, 880px" /></span></figure>}
          {caption && term.image?.url && <p className="pp-caption">{caption}</p>}
          <section className="pp-section gl-definition" aria-labelledby="definicao"><h2 id="definicao">Definição</h2>{term.summary && <p className="gl-summary">{term.summary}</p>}</section>
          {sections.map(([key, label, id]) => <section key={key} className="pp-section" aria-labelledby={id}><h2 id={id}>{label}</h2><div className="prose pp-prose" dangerouslySetInnerHTML={{ __html: enhanceRichHtml(term[key]).html }} /></section>)}
          {terms.length > 0 && <section className="pp-section" aria-labelledby="termos-relacionados"><h2 id="termos-relacionados">Termos relacionados</h2>
            <div className="gl-grid gl-grid-related">{terms.map(t => <TermCard key={t.id} term={t} preview={preview} />)}</div>
          </section>}
          {(people.length > 0 || events.length > 0) && <section className="pp-section" aria-labelledby="personagens-eventos"><h2 id="personagens-eventos">Personagens e eventos</h2>
            <ul className="ev-rel">{[...people.map(p => ({ key: `p${p.id}`, kind: 'Personagem', title: p.name, url: p.url, image: p.image, note: p.note })), ...events.map(e => ({ key: `e${e.id}`, kind: e.range || 'Evento', title: e.title, url: e.url, image: e.image, note: e.note }))]
              .map(x => <li key={x.key}>{link(x.url, <><span className="ev-rel-media"><Portrait image={x.image} sizes="160px" /></span><span><small>{x.kind}</small><b>{x.title}</b>{x.note && <em>{x.note}</em>}</span></>)}</li>)}</ul>
          </section>}
          {hasSources && <section className="pp-section" aria-labelledby="fontes"><h2 id="fontes">Referências bibliográficas e fontes</h2>
            {refs.cited.length > 0 && <><h3>Obras citadas e consultadas</h3><References items={refs.cited} /></>}
            {refs.primary.length > 0 && <><h3>Fontes primárias e documentos</h3><References items={refs.primary} /></>}
          </section>}
          {hasFurther && <section className="pp-section" aria-labelledby="leituras"><h2 id="leituras">Leituras complementares</h2>
            {refs.further.length > 0 && <References items={refs.further} />}
            <BookShelf books={term.books} eyebrow="LIVROS RECOMENDADOS" title="Para aprofundar" desc="Indicações da curadoria para ir além deste conceito. Não fazem parte das fontes citadas." />
          </section>}
          {ad}
          {continueItems.length > 0 && <section className="pp-section pp-continue" aria-labelledby="continue-explorando">
            <div className="pp-continue-head"><h2 id="continue-explorando">Continue explorando</h2></div>
            <ul>{continueItems.map(item => {
              const body = <><span className="pp-continue-media"><Portrait image={item.image} sizes="150px" /></span><span><small>{item.kind}</small><b>{item.title}</b>{item.soon && <em className="ev-soon">Em breve</em>}</span></>
              return <li key={item.key}>{item.soon || preview ? <span className="pp-continue-item is-soon" aria-disabled={item.soon || undefined}>{body}</span> : <Link to={item.to}>{body}</Link>}</li>
            })}</ul>
          </section>}
          {!withSide && !preview && <div className="gl-share"><Share name={term.term} /></div>}
        </div>
      </div>
    </div>
  )
}
