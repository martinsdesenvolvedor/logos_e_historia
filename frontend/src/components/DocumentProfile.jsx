import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Download, ExternalLink, FileText } from 'lucide-react'
import { Breadcrumbs } from './Breadcrumbs'
import { BookShelf } from './BookCard'
import { Portrait, References, Share } from './PersonProfile'
import { REFERENCE_GROUPS, contextSections, documentActions, formatBytes, hasReferences, hasText, readingTabs } from '../lib/documents'
import { enhanceRichHtml } from '../lib/richHtml'

/** Documentos históricos · peças públicas compartilhadas (listagem, detalhe, Home e pré-visualização do painel). */

const meta = doc => [doc.author, doc.range].filter(Boolean).join(' · ')

/** Cartão ilustrado compacto (PDF p. 8, “Documentos para explorar”): imagem panorâmica baixa, tipo, título e chamada. */
export function DocumentCard({ doc, preview = false }) {
  const body = <>
    <span className="doc-card-media"><Portrait image={doc.image} sizes="(max-width: 700px) 100vw, 400px" /></span>
    <span className="doc-card-body">
      <small>{doc.type?.name || 'Documento'}</small>
      <b>{doc.title}</b>
      {meta(doc) && <span className="doc-card-meta">{meta(doc)}</span>}
      <em>Consultar fonte <ChevronRight size={15} aria-hidden="true" /></em>
    </span>
  </>
  return preview ? <span className="doc-card">{body}</span> : <Link to={doc.url} className="doc-card" aria-label={`Consultar documento: ${doc.title}`}>{body}</Link>
}

function TextBlock({ title, block, lines }) {
  if (!block || !hasText(block.html)) return null
  const id = lines.filter(([, v]) => v)
  return (
    <div className="doc-text">
      <h3>{title}</h3>
      {id.length > 0 && <dl className="doc-ident">{id.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      <div className="prose pp-prose doc-source" dangerouslySetInnerHTML={{ __html: enhanceRichHtml(block.html).html }} />
    </div>
  )
}

const licenseOf = block => (block?.license ? <>{block.license_url ? <a href={block.license_url} target="_blank" rel="noopener noreferrer">{block.license}</a> : block.license}{block.credit ? ` · ${block.credit}` : ''}</> : null)

/** Ficha do documento (PDF p. 9): ficha lateral, imagem com natureza declarada, abas de leitura acessíveis e fontes ao final. */
export function DocumentProfile({ doc, ad = null, preview = false }) {
  const tabs = readingTabs(doc)
  const [tab, setTab] = useState(null)
  const current = tabs.some(t => t.id === tab) ? tab : tabs[0]?.id
  const tabRefs = useRef({})
  const refs = doc.references || {}
  const further = refs.further || []
  const hasFurther = further.length > 0 || doc.books?.length > 0
  const related = [
    ...(doc.events || []).map(e => ({ key: `e${e.id}`, kind: 'Evento', title: e.title, url: e.url, image: e.image, note: e.note })),
    ...(doc.people || []).map(p => ({ key: `p${p.id}`, kind: 'Personagem', title: p.name, url: p.url, image: p.image, note: p.note })),
    ...(doc.terms || []).map(t => ({ key: `t${t.id}`, kind: 'Glossário', title: t.term, url: t.url, image: t.image, note: t.note })),
    ...(doc.documents || []).map(d => ({ key: `d${d.id}`, kind: d.type?.name || 'Documento', title: d.title, url: d.url, image: d.image, note: d.note })),
  ]
  const continueItems = [
    ...(doc.articles || []).map(a => ({ key: `a${a.id}`, kind: 'Estudo', title: a.title, to: `/artigos/${a.slug}`, image: a.cover_image })),
    ...(doc.themes || []).map(t => ({ key: `t${t.id}`, kind: 'Tema', title: t.name, to: `/artigos?tema=${t.slug}`, image: t.cover_image })),
  ]
  const prov = doc.provenance || {}
  const provenance = [
    ['Instituição responsável', [prov.repository, prov.repository_kind].filter(Boolean).join(' · ')],
    ['Coleção', prov.collection], ['Código no acervo', prov.shelfmark], ['Edição consultada', prov.consulted_edition],
    ['Crédito obrigatório', prov.required_credit],
    ['Acesso em', prov.accessed_on ? new Date(`${prov.accessed_on}T12:00:00`).toLocaleDateString('pt-BR') : ''],
  ].filter(([, v]) => v)
  const facts = [
    doc.original_title ? ['Título original', doc.original_title] : null,
    doc.author || doc.authorship_label ? ['Autoria', [doc.author, doc.authorship_label && doc.authorship_label !== 'Conhecida' ? `(${doc.authorship_label.toLowerCase()})` : ''].filter(Boolean).join(' ')] : null,
    doc.range ? ['Data', doc.range] : null,
    doc.place_of_origin ? ['Local de origem', doc.place_of_origin] : null,
    doc.language ? ['Idioma', doc.language] : null,
    doc.type ? ['Tipo', doc.type.name] : null,
    doc.period ? ['Período', doc.period.name] : null,
    prov.repository ? ['Procedência', [prov.repository, prov.shelfmark].filter(Boolean).join(' · ')] : null,
  ].filter(Boolean)
  const withheld = doc.withheld || []
  const actions = documentActions(doc)
  const index = [
    tabs.length ? ['Leitura do documento', 'leitura'] : null,
    provenance.length || prov.notes ? ['Procedência e acervo', 'procedencia'] : null,
    hasReferences(doc) ? ['Referências bibliográficas e fontes', 'fontes'] : null,
    hasFurther ? ['Leituras complementares', 'leituras'] : null,
    related.length ? ['Relações com outros estudos', 'relacoes'] : null,
    continueItems.length ? ['Continue explorando', 'continue-explorando'] : null,
  ].filter(Boolean)
  const caption = [doc.image?.kind_label, doc.image?.credit, doc.image?.source].filter(Boolean).join(' · ')
  const go = id => e => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }
  const link = (to, children) => (preview || !to ? <span>{children}</span> : <Link to={to}>{children}</Link>)
  const openTab = id => { setTab(id); document.getElementById('leitura')?.scrollIntoView({ block: 'start' }); tabRefs.current[id]?.focus() }
  const onTabKey = e => {
    const i = tabs.findIndex(t => t.id === current)
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const target = tabs[(next + tabs.length) % tabs.length].id
    setTab(target)
    tabRefs.current[target]?.focus()
  }
  const tr = doc.transcription, tl = doc.translation, orig = doc.original_text

  return (
    <div className="pp-detail doc-detail shell">
      <header className="page-intro taxonomy-intro">
        <Breadcrumbs items={[{ label: 'Biblioteca' }, { label: 'Documentos históricos', to: '/documentos' }, { label: doc.title, current: true }]} />
        <span className="eyebrow">DOCUMENTOS HISTÓRICOS</span><h1>{doc.title}</h1>
        {meta(doc) || doc.type ? <p className="lead">{[doc.type?.name, meta(doc)].filter(Boolean).join(' · ')}</p> : null}
        <i className="taxonomy-rule" aria-hidden="true" />
      </header>
      <div className="pp-layout">
        <aside className="pp-side doc-side" aria-label="Ficha da fonte">
          <span className="pp-side-title">FICHA DA FONTE</span>
          <dl>{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            {(doc.rights || []).length > 0 && <div><dt>Direitos</dt><dd><ul className="doc-rights">{doc.rights.map(r => <li key={r.aspect}><b>{r.label}:</b> {r.public && r.license_url ? <a href={r.license_url} target="_blank" rel="noopener noreferrer">{r.license || r.status_label}</a> : (r.license || r.status_label)}{r.public && r.credit ? ` · ${r.credit}` : ''}</li>)}</ul></dd></div>}
          </dl>
          {withheld.length > 0 && <p className="doc-withheld">{withheld.length > 1 ? 'Textos do documento não reproduzidos' : 'Texto do documento não reproduzido'} no portal: direitos de reprodução não verificados ou restritos. Consulte o acervo original.</p>}
          {prov.source_url && !preview && <a className="doc-source-link" href={prov.source_url} target="_blank" rel="noopener noreferrer">Consultar fonte original <ChevronRight size={15} aria-hidden="true" /></a>}
          {index.length > 1 && <nav className="pp-index" aria-label="Nesta página"><span className="pp-side-title">NESTA PÁGINA</span><ul>{index.map(([label, id]) => <li key={id}><a href={`#${id}`} onClick={go(id)}>{label}</a></li>)}</ul></nav>}
          {!preview && <Share name={doc.title} />}
        </aside>
        <div className="pp-main doc-main">
          {doc.image?.url && <figure className="ev-hero doc-hero"><span className="ev-hero-media"><Portrait image={doc.image} eager sizes="(max-width: 1100px) 100vw, 880px" /></span></figure>}
          {doc.image?.url && <p className="pp-caption">{caption}{['artistic', 'contextual'].includes(doc.image.kind) ? ' · não representa o documento original' : ''}</p>}
          {doc.summary && <p className="doc-summary">{doc.summary}</p>}
          {actions.length > 0 && <div className="doc-actions">{actions.map(a => (a.tab
            ? <button key={a.key} type="button" className="doc-action" onClick={() => openTab(a.tab)}>{a.label}</button>
            : preview ? <span key={a.key} className="doc-action is-static">{a.label}</span>
              : <a key={a.key} className={`doc-action${a.key === 'fonte' ? ' is-primary' : ''}`} href={a.href} {...(a.download ? { download: '' } : { target: '_blank', rel: 'noopener noreferrer' })}>
                {a.key === 'baixar' ? <Download size={15} aria-hidden="true" /> : a.key === 'ver' ? <FileText size={15} aria-hidden="true" /> : <ExternalLink size={15} aria-hidden="true" />}{a.label}{a.key === 'baixar' && doc.file?.size ? ` (${formatBytes(doc.file.size)})` : ''}
              </a>))}</div>}

          {tabs.length > 0 && <section className="doc-reading" id="leitura" aria-label="Leitura do documento">
            <div className="doc-tabs" role="tablist" aria-label="Áreas de leitura">
              {tabs.map(t => <button key={t.id} ref={el => { tabRefs.current[t.id] = el }} type="button" role="tab" id={`aba-${t.id}`} aria-controls={`painel-${t.id}`} aria-selected={current === t.id} tabIndex={current === t.id ? 0 : -1} className={current === t.id ? 'is-active' : ''} onClick={() => setTab(t.id)} onKeyDown={onTabKey}>{t.label}</button>)}
            </div>
            <div className="doc-panel" role="tabpanel" id={`painel-${current}`} aria-labelledby={`aba-${current}`} tabIndex={0}>
              {current === 'contexto' && contextSections(doc).map(([key, label]) => <div key={key} className="doc-block"><h3>{label}</h3><div className="prose pp-prose" dangerouslySetInnerHTML={{ __html: enhanceRichHtml(doc[key]).html }} /></div>)}
              {current === 'transcricao' && <>
                <TextBlock title={`Texto no idioma original${orig?.language ? ` (${orig.language})` : ''}`} block={orig} lines={[['Licença', licenseOf(orig)]]} />
                <TextBlock title="Transcrição" block={tr} lines={[['Responsável', tr?.author], ['Edição utilizada', tr?.edition], ['Instituição', tr?.institution], ['Referência', tr?.reference?.text], ['Data ou versão', tr?.version], ['Licença', licenseOf(tr)]]} />
              </>}
              {current === 'traducao' && <>
                <TextBlock title={tl?.kind_label || 'Tradução'} block={tl} lines={[['Tradução', tl?.author], ['Edição utilizada', tl?.edition], ['Instituição', tl?.institution], ['Referência', tl?.reference?.text], ['Data ou versão', tl?.version], ['Licença', licenseOf(tl)]]} />
                {hasText(tl?.notes) && <div className="doc-block"><h3>Notas do tradutor</h3><div className="prose pp-prose" dangerouslySetInnerHTML={{ __html: enhanceRichHtml(tl.notes).html }} /></div>}
              </>}
              {current === 'notas' && [['notes', 'Notas explicativas'], ['commentary', 'Comentários editoriais']].filter(([k]) => hasText(doc[k])).map(([key, label]) => <div key={key} className="doc-block"><h3>{label}</h3><div className="prose pp-prose" dangerouslySetInnerHTML={{ __html: enhanceRichHtml(doc[key]).html }} /></div>)}
              {(current === 'transcricao' || current === 'traducao') && (doc.numbering || doc.citation_unit) && <p className="doc-panel-note">{[doc.numbering, doc.citation_unit && `Unidade de citação: ${doc.citation_unit.toLowerCase()}`].filter(Boolean).join(' · ')}</p>}
            </div>
          </section>}

          {(provenance.length > 0 || prov.notes) && <section className="pp-section" aria-labelledby="procedencia"><h2 id="procedencia">Procedência e acervo</h2>
            <dl className="doc-prov">{provenance.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              {prov.source_url && !preview && <div><dt>Página oficial</dt><dd><a href={prov.source_url} target="_blank" rel="noopener noreferrer">Consultar no acervo <ExternalLink size={12} aria-hidden="true" /></a></dd></div>}
              {prov.rights_page_url && !preview && <div><dt>Direitos e permissões</dt><dd><a href={prov.rights_page_url} target="_blank" rel="noopener noreferrer">Condições do acervo <ExternalLink size={12} aria-hidden="true" /></a></dd></div>}
            </dl>
            {prov.notes && <p className="doc-prov-notes">{prov.notes}</p>}
          </section>}

          {hasReferences(doc) && <section className="pp-section" aria-labelledby="fontes"><h2 id="fontes">Referências bibliográficas e fontes</h2>
            {REFERENCE_GROUPS.filter(([key]) => refs[key]?.length).map(([key, label]) => <div key={key}><h3>{label}</h3><References items={refs[key]} /></div>)}
          </section>}
          {hasFurther && <section className="pp-section" aria-labelledby="leituras"><h2 id="leituras">Leituras complementares</h2>
            {further.length > 0 && <References items={further} />}
            <BookShelf books={doc.books} eyebrow="LIVROS RECOMENDADOS" title="Para aprofundar" desc="Indicações da curadoria para ir além deste documento. Não fazem parte das fontes consultadas." />
          </section>}
          {ad}
          {related.length > 0 && <section className="pp-section" aria-labelledby="relacoes"><h2 id="relacoes">Relações com outros estudos</h2>
            <ul className="ev-rel">{related.map(x => <li key={x.key}>{link(x.url, <><span className="ev-rel-media"><Portrait image={x.image} sizes="160px" /></span><span><small>{x.kind}</small><b>{x.title}</b>{x.note && <em>{x.note}</em>}</span></>)}</li>)}</ul>
          </section>}
          {continueItems.length > 0 && <section className="pp-section pp-continue" aria-labelledby="continue-explorando">
            <div className="pp-continue-head"><h2 id="continue-explorando">Continue explorando</h2></div>
            <ul>{continueItems.map(item => {
              const body = <><span className="pp-continue-media"><Portrait image={item.image} sizes="150px" /></span><span><small>{item.kind}</small><b>{item.title}</b></span></>
              return <li key={item.key}>{preview ? <span className="pp-continue-item">{body}</span> : <Link to={item.to}>{body}</Link>}</li>
            })}</ul>
          </section>}
        </div>
      </div>
    </div>
  )
}

/** Documentos relacionados nos outros módulos (Personagens, Eventos, Glossário): só os publicados, com link. */
export function RelatedDocuments({ items }) {
  if (!items?.length) return null
  return (
    <section className="pp-section" aria-labelledby="documentos-relacionados"><h2 id="documentos-relacionados">Documentos históricos</h2>
      <ul className="ev-rel">{items.map(d => <li key={d.id}><Link to={d.url}><span className="ev-rel-media"><Portrait image={d.image} sizes="160px" /></span><span><small>{d.type?.name || 'Documento'}</small><b>{d.title}</b>{d.range && <em>{d.range}</em>}</span></Link></li>)}</ul>
    </section>
  )
}
