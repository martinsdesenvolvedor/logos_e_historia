import { useEffect, useRef, useState } from 'react'
import { BookOpen, Search, X } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { AffiliateNotice, BookCard } from '../components/BookCard'
import { Breadcrumbs } from '../components/Breadcrumbs'
import { ErrorBlock, LoadingBlock } from '../components/DataState'
import { EmptyState } from '../components/Editorial'
import { useDebounced } from '../hooks/useDebounced'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useResource } from '../hooks/useResource'

/**
 * Bibliografia / Referências recomendadas: vitrine editorial dos livros ativos (destaques da curadoria primeiro).
 * Cada card leva ao link de afiliado; quando o livro é indicado em artigos publicados, o card mostra onde.
 */
export default function BibliographyPage() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') || ''
  const [term, setTerm] = useState(q)
  const inputRef = useRef(null)
  const debounced = useDebounced(term)
  useEffect(() => { if (debounced.trim() !== q) setParams(debounced.trim() ? { q: debounced.trim() } : {}, { replace: true }) }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setTerm(current => (current.trim() === q ? current : q)) }, [q])
  const res = useResource(`/books/${q ? `?q=${encodeURIComponent(q)}` : ''}`)
  useDocumentMeta({ title: 'Bibliografia recomendada', description: 'Livros recomendados pelo Lógos & História para aprofundar os estudos de teologia, história do cristianismo e história geral.' })
  const books = Array.isArray(res.data) ? res.data : res.data?.results || []
  const ready = res.status === 'success' || (res.status === 'refreshing' && res.data)
  const featured = q ? [] : books.filter(book => book.featured)
  const rest = q ? books : books.filter(book => !book.featured)
  return (
    <main id="conteudo" tabIndex="-1" className="page shell bibliography-page">
      <header className="page-intro taxonomy-intro biblio-intro">
        <Breadcrumbs items={[{ label: 'Biblioteca', to: '/artigos' }, { label: 'Bibliografia', current: true }]} />
        <span className="eyebrow">REFERÊNCIAS RECOMENDADAS</span>
        <h1>Bibliografia</h1>
        <p className="lead">Obras selecionadas para aprofundar os estudos: fontes, introduções e referências que acompanham os artigos da biblioteca.</p>
        <i className="taxonomy-rule" aria-hidden="true" />
      </header>

      <div className="saved-filters biblio-filters">
        <form className="saved-search" role="search" onSubmit={event => { event.preventDefault(); setParams(term.trim() ? { q: term.trim() } : {}, { replace: true }) }}>
          <Search size={17} aria-hidden="true" /><label className="sr-only" htmlFor="biblio-q">Pesquisar livros</label>
          <input ref={inputRef} id="biblio-q" value={term} onChange={event => setTerm(event.target.value)} placeholder="Pesquisar por título ou autor" />
          {term && <button type="button" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); setParams({}, { replace: true }); inputRef.current?.focus() }}><X size={16} aria-hidden="true" /></button>}
        </form>
        {ready && <span className="biblio-count" aria-live="polite">{books.length} {books.length === 1 ? 'obra' : 'obras'}{q ? (books.length === 1 ? ' encontrada' : ' encontradas') : ' recomendadas'}</span>}
      </div>

      {res.status === 'loading' && <LoadingBlock />}
      {res.status === 'error' && <ErrorBlock onRetry={res.retry} />}
      {ready && !books.length && (q
        ? <EmptyState title="Nenhuma obra encontrada">Tente outro título ou o nome do autor.</EmptyState>
        : <EmptyState title="A bibliografia está sendo preparada">Em breve, as obras recomendadas aparecerão aqui.</EmptyState>)}

      {ready && featured.length > 0 && <section className="biblio-section biblio-featured" aria-labelledby="biblio-featured-title">
        <h2 id="biblio-featured-title" className="biblio-section-title"><BookOpen size={18} aria-hidden="true" /> Destaques da curadoria</h2>
        <div className="book-grid book-grid-featured">{featured.map(book => <BookCard key={book.id} book={book} articles={book.articles} sizes="(max-width: 600px) 72vw, 300px" />)}</div>
      </section>}

      {ready && rest.length > 0 && <section className="biblio-section" aria-labelledby="biblio-all-title">
        {featured.length > 0 && <h2 id="biblio-all-title" className="biblio-section-title">Todas as recomendações</h2>}
        {!featured.length && <h2 id="biblio-all-title" className="sr-only">Obras recomendadas</h2>}
        <div className="book-grid book-grid-page">{rest.map(book => <BookCard key={book.id} book={book} articles={book.articles} />)}</div>
      </section>}

      {ready && books.length > 0 && <AffiliateNotice className="biblio-note" />}
    </main>
  )
}
