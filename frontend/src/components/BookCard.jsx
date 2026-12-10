/**
 * Cards da Bibliografia recomendada (referência acadêmica + vitrine de afiliado). Reutilizáveis em artigos, na página
 * Bibliografia e, no futuro, em personagens, eventos, glossário, linha do tempo e enciclopédia.
 *  - BookCard variant="tile": capa dominante no topo, autor em destaque, título, descrição em 2 linhas e CTA "Saiba mais".
 *  - BookCard variant="compact": horizontal, para colunas laterais.
 *  - BookShelf: bloco "Bibliografia recomendada" com aviso de afiliado.
 * Sempre com os dados reais cadastrados; sem capa, uma capa tipográfica elegante (nunca um espaço vazio).
 */
import { ArrowRight, ArrowUpRight, BookOpen } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AFFILIATE_REL, coverAlt, initials, safeAffiliateUrl } from '../lib/books'

function BookCover({ book, sizes }) {
  const cover = book.cover
  if (cover?.url) {
    return <img src={cover.url} srcSet={cover.srcset || undefined} sizes={sizes} alt={coverAlt(book)} width={cover.width || undefined} height={cover.height || undefined} loading="lazy" decoding="async" />
  }
  return (
    <span className="book-fallback" role="img" aria-label={coverAlt(book)}>
      <i aria-hidden="true">{initials(book.title) || <BookOpen size={22} />}</i>
      <b>{book.title}</b>
      <small>{book.author}</small>
    </span>
  )
}

// Avaliações de clientes não são exibidas (decisão editorial; pelas regras do Programa de Associados da Amazon, só viriam da API oficial).

function AffiliateLink({ book, className, children, label }) {
  const href = safeAffiliateUrl(book.affiliate_url)
  if (!href) return <span className={`${className} is-disabled`} aria-disabled="true">{children}</span>
  return <a className={className} href={href} target="_blank" rel={AFFILIATE_REL} aria-label={label} data-book={book.slug || undefined}>{children}</a>
}

export function BookCard({ book, variant = 'tile', note = book?.note, articles, sizes = '(max-width: 600px) 72vw, 260px' }) {
  const label = `Saiba mais sobre ${book.title}, de ${book.author} (abre o site da Amazon em nova aba)`
  if (variant === 'compact') {
    return (
      <article className="book-compact">
        <AffiliateLink book={book} className="book-compact-cover" label={label}><BookCover book={book} sizes="72px" /></AffiliateLink>
        <div className="book-compact-body">
          <span className="book-author">{book.author}</span>
          <h3>{book.title}</h3>
          <AffiliateLink book={book} className="book-compact-cta" label={label}>Saiba mais <ArrowUpRight size={14} aria-hidden="true" /></AffiliateLink>
          {safeAffiliateUrl(book.affiliate_url) && <small className="book-store" aria-hidden="true">Amazon</small>}
        </div>
      </article>
    )
  }
  // Padrão da Bibliografia: capa da edição, autor em destaque, título, descrição breve (2 linhas), botão dourado
  // "Saiba mais" com o link de afiliado e indicação discreta de destino. Sem estrelas, avaliações ou preços.
  return (
    <article className={`book-tile${book.featured ? ' is-featured' : ''}`}>
      <AffiliateLink book={book} className="book-tile-cover" label={label}>
        <BookCover book={book} sizes={sizes} />
        {note ? <span className="book-ribbon">{note}</span> : book.featured && <span className="book-ribbon is-featured">Destaque da curadoria</span>}
      </AffiliateLink>
      <div className="book-tile-body">
        <span className="book-author">{book.author}</span>
        <h3 title={book.subtitle ? `${book.title}: ${book.subtitle}` : book.title}>{book.title}</h3>
        {book.subtitle && <p className="book-subtitle" title={book.subtitle}>{book.subtitle}</p>}
        <p className="book-desc">{book.short_description}</p>
        {articles?.length > 0 && <p className="book-cited">Indicado em <Link to={`/artigos/${articles[0].slug}`}>{articles[0].title}</Link>{articles.length > 1 && ` e mais ${articles.length - 1}`}</p>}
        <AffiliateLink book={book} className="book-cta" label={label}>Saiba mais <ArrowUpRight size={16} aria-hidden="true" /></AffiliateLink>
        {safeAffiliateUrl(book.affiliate_url) && <small className="book-store" aria-hidden="true">Link de afiliado · Amazon</small>}
      </div>
    </article>
  )
}

/** Declaração de associado (Cláusula 5 do Contrato Operacional do Programa de Associados da Amazon Brasil) + identificação dos links. */
export const AFFILIATE_DISCLOSURE = 'Como participante do Programa de Associados da Amazon, sou remunerado pelas compras qualificadas efetuadas.'
export const AffiliateNotice = ({ className = '' }) => (
  <p className={`affiliate-note ${className}`}><b>Publicidade · links de afiliado.</b> {AFFILIATE_DISCLOSURE} Os botões “Saiba mais” levam ao site da Amazon; comprar por eles não altera o preço para você.</p>
)

/** Bloco ao final do artigo (e reutilizável em outros módulos). */
export function BookShelf({ books, title = 'Leituras para aprofundar', eyebrow = 'LEITURAS COMPLEMENTARES', link = true, desc = 'Indicações da curadoria para ir além deste estudo. Não fazem parte das fontes citadas no artigo.' }) {
  if (!books?.length) return null
  return (
    <section className="book-shelf" aria-labelledby="book-shelf-title">
      <div className="book-shelf-head">
        <div><span className="eyebrow">{eyebrow}</span><h2 id="book-shelf-title">{title}</h2><p className="book-shelf-desc">{desc}</p></div>
        {link && <Link className="book-shelf-link" to="/bibliografia">Ver bibliografia completa <ArrowRight size={15} aria-hidden="true" /></Link>}
      </div>
      <div className={`book-grid book-grid-shelf${books.length === 1 ? ' is-single' : ''}`}>{books.map(book => <BookCard key={book.id} book={book} />)}</div>
      <AffiliateNotice />
    </section>
  )
}

/** Versão resumida para a coluna lateral do artigo (até 3 livros). */
export function BookSideList({ books, max = 3 }) {
  if (!books?.length) return null
  return (
    <section className="side-block book-side" aria-labelledby="book-side-title">
      <small id="book-side-title">LEITURAS RECOMENDADAS</small>
      <div className="book-side-list">{books.slice(0, max).map(book => <BookCard key={book.id} book={book} variant="compact" />)}</div>
      {books.length > max && <a className="book-side-more" href="#book-shelf-title">Ver as {books.length} indicações</a>}
    </section>
  )
}
