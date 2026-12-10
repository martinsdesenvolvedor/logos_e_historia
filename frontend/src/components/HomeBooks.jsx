/**
 * Vitrine "Bibliografia recomendada" da Home com os livros REAIS (ativos) da API pública /api/books/.
 * Mesma composição do modelo homologado: fundo escuro, carrossel 4/2/1 com autoplay, e o BookCard reutilizável.
 * Sem livros ativos (ou enquanto carrega / em erro), nada é renderizado: nenhum espaço vazio na Home.
 */
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useResource } from '../hooks/useResource'
import { AffiliateNotice, BookCard } from './BookCard'
import { CardCarousel } from './EditorialModules'

export const HOME_BOOKS_MAX = 12

/** Livros ativos (destaques da curadoria primeiro, ordem da API), no máximo 12. */
export function useActiveBooks() {
  const res = useResource('/books/')
  const list = Array.isArray(res.data) ? res.data : res.data?.results || []
  return res.status === 'success' || res.status === 'refreshing' ? list.slice(0, HOME_BOOKS_MAX) : []
}

/** Carrossel + link para a página completa + declaração de associado (usado também no modelo do ensaio). */
export function BookCarousel({ books, showLink = true }) {
  if (!books?.length) return null
  return (
    <>
      <CardCarousel items={books} getKey={book => book.id} label="Bibliografia recomendada" perView={{ desktop: 4, tablet: 2, mobile: 1 }} autoplay={7000} loop renderItem={book => <BookCard book={book} sizes="(max-width: 600px) 86vw, (max-width: 1100px) 45vw, 280px" />} />
      <div className="home-books-foot">
        <AffiliateNotice />
        {showLink && <Link className="mod-action" to="/bibliografia">Ver bibliografia completa <ArrowRight size={14} aria-hidden="true" /></Link>}
      </div>
    </>
  )
}

export default function HomeBooks({ books }) {
  if (!books?.length) return null
  return (
    <section className="home-future home-dark home-books" aria-labelledby="home-books-title">
      <div className="shell section">
        <div className="section-head">
          <div><span className="eyebrow">LEITURAS RECOMENDADAS</span><h2 id="home-books-title">Bibliografia recomendada</h2><p className="section-desc">Obras selecionadas para aprofundar os estudos de teologia e história.</p></div>
          <Link className="mod-action" to="/bibliografia">Ver bibliografia completa <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        <BookCarousel books={books} showLink={false} />
      </div>
    </section>
  )
}
