import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronRight, FilterX, Link2, Search, SlidersHorizontal, X } from 'lucide-react'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { EmptyState } from '../components/Editorial'
import { ErrorBlock, LoadingBlock } from '../components/DataState'
import { Pager } from '../components/Pager'
import { Portrait } from '../components/PersonProfile'
import { useDebounced } from '../hooks/useDebounced'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useResource } from '../hooks/useResource'
import { liveParam, withChanges } from '../lib/pagination'
import { QUERY_MAX, SEARCH_FILTERS, SEARCH_ORDERS, SEARCH_SCOPES, fmtCount, readSearch, reformulationTips, searchApiPath, snippetParts, visibleFacets, visibleRanges, visibleTabs, yearLabel } from '../lib/search'

const PAGE_SIZE = 20

function Snippet({ segments }) {
  const parts = snippetParts(segments)
  if (!parts.length) return null
  return <p className="srch-snippet">{parts.map(part => (part.highlighted ? <mark key={part.key}>{part.text}</mark> : <span key={part.key}>{part.text}</span>))}</p>
}

function ResultCard({ item }) {
  const meta = [item.date, item.subtitle].filter(Boolean)
  return (
    <li>
      <Link to={item.url} className="srch-card">
        <span className={`srch-thumb${item.kind === 'book' ? ' is-cover' : ''}`}><Portrait image={item.image} sizes="160px" /></span>
        <span className="srch-body">
          <small className="srch-kind">{item.kind_label}</small>
          <b className="srch-title">{item.title}</b>
          <Snippet segments={item.snippet} />
          {(meta.length > 0 || item.match) && <span className="srch-meta">
            {meta.map(text => <span key={text}>{text}</span>)}
            {item.match && <em className={`srch-why${item.via === 'direto' ? '' : ' is-indirect'}`}>
              {item.via === 'relacionamento' && <Link2 size={13} aria-hidden="true" />}
              {item.match}{item.via === 'relacionamento' && item.associations?.length ? `: ${item.associations.join(', ')}` : ''}
            </em>}
          </span>}
        </span>
        <span className="srch-open" aria-hidden="true">Abrir <ChevronRight size={15} /></span>
      </Link>
    </li>
  )
}

function FilterSelect({ id, label, value, all, options, onChange }) {
  return (
    <div className="srch-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={event => onChange(event.target.value)}>
        {all && <option value="">{all}</option>}
        {value && !options.some(o => o.value === value) && <option value={value}>{value}</option>}
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
}

/** Ano com era (a.C./d.C.): o valor enviado é negativo antes de Cristo. Aplica ao sair do campo ou com Enter. */
function YearField({ id, label, value, onApply }) {
  const n = Number.parseInt(value, 10)
  const [year, setYear] = useState(Number.isFinite(n) ? String(Math.abs(n)) : '')
  const [era, setEra] = useState(Number.isFinite(n) && n < 0 ? 'ac' : 'dc')
  useEffect(() => {
    const v = Number.parseInt(value, 10)
    setYear(Number.isFinite(v) ? String(Math.abs(v)) : '')
    setEra(Number.isFinite(v) && v < 0 ? 'ac' : 'dc')
  }, [value])
  const apply = (y = year, e = era) => {
    const digits = String(y).replace(/\D/g, '').slice(0, 4)
    onApply(digits && Number(digits) > 0 ? String(e === 'ac' ? -Number(digits) : Number(digits)) : '')
  }
  return (
    <div className="srch-year">
      <label htmlFor={id}>{label}</label>
      <span>
        <input id={id} inputMode="numeric" pattern="[0-9]*" maxLength={4} placeholder="Ano" value={year}
          onChange={event => setYear(event.target.value.replace(/\D/g, ''))} onBlur={() => apply()}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); apply() } }} />
        <select aria-label={`Era de “${label}”`} value={era} onChange={event => { setEra(event.target.value); if (year) apply(year, event.target.value) }}>
          <option value="dc">d.C.</option><option value="ac">a.C.</option>
        </select>
      </span>
    </div>
  )
}

function AuthorField({ value, onApply }) {
  const [term, setTerm] = useState(value)
  useEffect(() => setTerm(value), [value])
  const apply = () => { if (term.trim() !== value) onApply(term.trim().slice(0, 80)) }
  return (
    <div className="srch-field">
      <label htmlFor="srch-autor">Autoria</label>
      <input id="srch-autor" type="search" placeholder="Nome do autor" value={term} maxLength={80}
        onChange={event => setTerm(event.target.value)} onBlur={apply}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); apply() } }} />
    </div>
  )
}

function Filters({ state, data, update, clearFilters }) {
  const facets = data?.facets || {}
  const groups = visibleFacets(facets, state.filters)
  const ranges = visibleRanges(facets, state.filters)
  const f = state.filters
  const active = Object.keys(f).length > 0 || state.ordem || state.abrangencia
  return (
    <div className="srch-filters">
      <p className="srch-side-title">Refinar resultados</p>
      <fieldset className="srch-scope">
        <legend>Abrangência da pesquisa</legend>
        {SEARCH_SCOPES.map(scope => (
          <label key={scope.value || 'todos'} className={state.abrangencia === scope.value ? 'is-current' : ''}>
            <input type="radio" name="srch-abrangencia" value={scope.value} checked={state.abrangencia === scope.value} onChange={() => update({ abrangencia: scope.value })} />
            <span><b>{scope.label}</b><small>{scope.hint}</small></span>
          </label>
        ))}
      </fieldset>
      <FilterSelect id="srch-tipo" label="Tipo de conteúdo" all="Todos os tipos" value={state.tipo}
        options={(data?.tabs || []).filter(t => t.count > 0 || t.slug === state.tipo).map(t => ({ value: t.slug, label: `${t.label} (${fmtCount(t.count)})` }))}
        onChange={v => update({ tipo: v })} />
      {groups.map(group => <FilterSelect key={group.param} id={`srch-${group.param}`} label={group.label} all={group.all} value={f[group.param] || ''} options={group.options} onChange={v => update({ [group.param]: v })} />)}
      {ranges.years && <fieldset className="srch-range">
        <legend>Data histórica</legend>
        <YearField id="srch-ano-de" label="De" value={f.ano_de || ''} onApply={v => update({ ano_de: v })} />
        <YearField id="srch-ano-ate" label="Até" value={f.ano_ate || ''} onApply={v => update({ ano_ate: v })} />
        {(f.ano_de || f.ano_ate) && <small>{[f.ano_de && `de ${yearLabel(f.ano_de)}`, f.ano_ate && `até ${yearLabel(f.ano_ate)}`].filter(Boolean).join(' ')}</small>}
      </fieldset>}
      {ranges.author && <AuthorField value={f.autor || ''} onApply={v => update({ autor: v })} />}
      {ranges.published && <fieldset className="srch-range">
        <legend>Publicação no portal</legend>
        <div className="srch-field"><label htmlFor="srch-pub-de">De</label><input id="srch-pub-de" type="date" value={f.publicado_de || ''} onChange={event => update({ publicado_de: event.target.value })} /></div>
        <div className="srch-field"><label htmlFor="srch-pub-ate">Até</label><input id="srch-pub-ate" type="date" value={f.publicado_ate || ''} onChange={event => update({ publicado_ate: event.target.value })} /></div>
      </fieldset>}
      <FilterSelect id="srch-ordem" label="Ordenação" value={state.ordem} options={SEARCH_ORDERS} onChange={v => update({ ordem: v })} />
      <button type="button" className="srch-clear" onClick={clearFilters} disabled={!active}><FilterX size={15} aria-hidden="true" />Limpar filtros</button>
    </div>
  )
}

// ---------------------------------------------------------------- /pesquisa (PDF p. 10)
export default function SearchPage() {
  const [params, setParams] = useSearchParams()
  const state = readSearch(params)
  useDocumentMeta({ title: state.q ? `Pesquisa: ${state.q}` : 'Pesquisar no portal', description: 'Pesquisa integrada em artigos, temas, personagens, eventos, linha do tempo, documentos, glossário e bibliografia.' })
  const [term, setTerm] = useState(state.q)
  const debounced = useDebounced(term)
  const inputRef = useRef(null)
  const resultsRef = useRef(null)
  const [showFilters, setShowFilters] = useState(false) // telas estreitas: filtros recolhidos
  const update = (changes, options) => setParams(withChanges(changes, options), { replace: true })
  useEffect(() => { // digitação: pesquisa após 600 ms (Enter aplica na hora); a URL é a fonte da verdade
    const next = debounced.trim().slice(0, QUERY_MAX)
    if (next !== liveParam('q')) update({ q: next })
  }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTerm(current => (current.trim() === state.q ? current : state.q)) }, [state.q]) // voltar/avançar no navegador

  const path = state.q ? searchApiPath(state, PAGE_SIZE) : null
  const res = useResource(path, { keepPrevious: true }) // respostas obsoletas são descartadas pelo próprio hook
  const data = path ? res.data : null
  const ready = res.status === 'success' || res.status === 'refreshing'
  const count = data?.count ?? 0
  const tabs = visibleTabs(data?.tabs, state.tipo)
  const clearFilters = () => {
    const next = new URLSearchParams()
    if (state.q) next.set('q', state.q)
    if (state.tipo) next.set('tipo', state.tipo)
    setParams(next, { replace: true })
  }
  const filtered = Object.keys(state.filters).length > 0 || Boolean(state.abrangencia)
  const goPage = page => { update({ page: page > 1 ? String(page) : '' }, { keepPage: true }); resultsRef.current?.scrollIntoView({ block: 'start' }) }
  const orderLabel = SEARCH_ORDERS.find(o => o.value === state.ordem)?.label || 'Relevância'
  const otherFilters = SEARCH_FILTERS.some(key => state.filters[key])

  return (
    <main id="conteudo" tabIndex="-1" className="page shell srch-page">
      <header className="page-intro taxonomy-intro">
        <Breadcrumbs items={[{ label: 'Pesquisa', current: true }]} />
        <span className="eyebrow">PESQUISA INTEGRADA</span><h1>Pesquisar no portal</h1>
        <p className="lead">Encontre conteúdos de diferentes áreas em um único lugar.</p><i className="taxonomy-rule" aria-hidden="true" />
      </header>

      <form className="pp-search srch-box" role="search" onSubmit={event => { event.preventDefault(); update({ q: term.trim().slice(0, QUERY_MAX) }) }}>
        <Search size={20} aria-hidden="true" /><label className="sr-only" htmlFor="srch-q">Pesquisar no portal</label>
        <input ref={inputRef} id="srch-q" type="search" data-instant-search autoComplete="off" maxLength={QUERY_MAX} placeholder="Pesquisar personagens, eventos, documentos, conceitos, livros…" value={term} onChange={event => setTerm(event.target.value)} />
        {term && <button type="button" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); update({ q: '' }); inputRef.current?.focus() }}><X size={16} /></button>}
      </form>

      {state.q && data && <nav className="srch-tabs" aria-label="Tipos de conteúdo">
        {tabs.map(tab => {
          const current = tab.slug === state.tipo
          return <button key={tab.slug || 'todos'} type="button" className={current ? 'is-current' : ''} aria-current={current ? 'true' : undefined} onClick={() => update({ tipo: tab.slug })}>
            {tab.label}<span className="srch-tab-count">{fmtCount(tab.count)}</span>
          </button>
        })}
      </nav>}

      {!state.q && <EmptyState title="O que você procura?">Pesquise por nomes, títulos, conceitos, autores ou palavras do texto: artigos, temas, personagens, eventos, linha do tempo, documentos, glossário e livros, juntos. Use aspas para uma expressão exata.</EmptyState>}

      {state.q && <div className="srch-layout">
        <aside className="srch-side" aria-label="Filtros da pesquisa">
          <button type="button" className="srch-side-toggle" aria-expanded={showFilters} aria-controls="srch-filters" onClick={() => setShowFilters(value => !value)}>
            <SlidersHorizontal size={16} aria-hidden="true" />Refinar resultados{filtered ? ` (${Object.keys(state.filters).length + (state.abrangencia ? 1 : 0)})` : ''}
          </button>
          <div id="srch-filters" className={`srch-side-panel${showFilters ? ' is-open' : ''}`}><Filters state={state} data={data} update={update} clearFilters={clearFilters} /></div>
        </aside>

        <section className="srch-results" ref={resultsRef} aria-labelledby="srch-results-title" aria-busy={res.status === 'refreshing' || undefined}>
          <div className="srch-results-head">
            <h2 id="srch-results-title">Resultados da pesquisa</h2>
            <label className="srch-order"><span>Ordenação:</span>
              <select value={state.ordem} onChange={event => update({ ordem: event.target.value })} aria-label="Ordenação dos resultados">
                {SEARCH_ORDERS.map(o => <option key={o.value} value={o.value}>{o.label.toLocaleLowerCase('pt-BR')}</option>)}
              </select>
            </label>
          </div>
          <p className="srch-count" role="status" aria-live="polite">
            {ready ? <>{count ? <><b>{fmtCount(count)}</b> {count === 1 ? 'resultado' : 'resultados'} para “{data?.query}”</> : <>Nenhum resultado para “{data?.query}”</>}
              {data?.approximate && count > 0 && <span className="srch-approx"> · nenhuma correspondência exata; exibindo grafias semelhantes</span>}
              {count > 0 && state.ordem && <span className="sr-only">, ordenados por {orderLabel.toLocaleLowerCase('pt-BR')}</span>}</> : res.status === 'loading' ? 'Pesquisando…' : ''}
          </p>

          {res.status === 'loading' && <LoadingBlock label="Pesquisando…" />}
          {res.status === 'error' && (res.error?.status === 429
            ? <ErrorBlock onRetry={res.retry} title="Muitas pesquisas em pouco tempo">Aguarde alguns instantes e tente novamente.</ErrorBlock>
            : <ErrorBlock onRetry={res.retry} title="Não foi possível concluir a pesquisa" />)}
          {ready && count === 0 && <div className="srch-empty">
            <EmptyState title="Nenhum conteúdo encontrado">Nenhum conteúdo publicado corresponde a esta pesquisa{otherFilters || state.tipo || state.abrangencia ? ' com os filtros escolhidos' : ''}.</EmptyState>
            <p className="srch-tips-title">Sugestões para reformular a pesquisa</p>
            <ul className="srch-tips">{reformulationTips(state).map(tip => <li key={tip}>{tip}</li>)}</ul>
            {(otherFilters || state.tipo || state.abrangencia) && <button type="button" className="srch-clear" onClick={() => setParams(new URLSearchParams({ q: state.q }), { replace: true })}><FilterX size={15} aria-hidden="true" />Pesquisar sem filtros</button>}
          </div>}
          {ready && count > 0 && <>
            <ol className="srch-list" style={res.status === 'refreshing' ? { opacity: 0.6 } : undefined}>
              {data.results.map(item => <ResultCard key={`${item.kind}-${item.url}-${item.title}`} item={item} />)}
            </ol>
            <Pager page={state.page} count={count} pageSize={PAGE_SIZE} onPage={goPage} noun={['resultado', 'resultados']} />
          </>}
        </section>
      </div>}
    </main>
  )
}
