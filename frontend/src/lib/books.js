/**
 * Bibliografia recomendada: regras puras dos cards de livro (testadas em tests/books.test.mjs).
 * Nada aqui inventa dados: avaliação e quantidade só aparecem quando cadastradas.
 */

/** Link de afiliado seguro para o botão "Saiba mais": somente http(s); qualquer outro esquema é descartado. */
export function safeAffiliateUrl(url) {
  const value = String(url || '').trim()
  return /^https?:\/\/[^\s]+$/i.test(value) ? value : ''
}

/** Atributos do link de afiliado: nova aba, sem repassar a página de origem, marcado como patrocinado. */
export const AFFILIATE_REL = 'sponsored noopener noreferrer'

const NUMBER = new Intl.NumberFormat('pt-BR')

/** Avaliação discreta ("4,7" e "1.234 avaliações") ou null quando não cadastrada / fora de 0–5. */
export function ratingInfo(book) {
  const value = Number(book?.rating)
  if (book?.rating === null || book?.rating === undefined || book?.rating === '' || !Number.isFinite(value) || value < 0 || value > 5) return null
  const count = Number(book.rating_count)
  const hasCount = Number.isInteger(count) && count > 0
  return {
    value,
    label: value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    stars: Math.round(value * 2) / 2, // meias estrelas
    count: hasCount ? count : null,
    countLabel: hasCount ? `${NUMBER.format(count)} ${count === 1 ? 'avaliação' : 'avaliações'}` : '',
  }
}

/** Texto alternativo da capa: o cadastrado ou um descritivo a partir do título e do autor. */
export function coverAlt(book) {
  return book?.cover?.alt || `Capa do livro ${book?.title || ''}${book?.author ? `, de ${book.author}` : ''}`.trim()
}

/** Linha de detalhes bibliográficos (editora · ano), sem campos vazios. */
export function bookDetails(book) {
  return [book?.publisher, book?.year].filter(Boolean).join(' · ')
}

/** Iniciais para a capa tipográfica de reserva (sem imagem cadastrada). */
export function initials(text) {
  return String(text || '').split(/\s+/).filter(word => word.length > 2 || /^[A-ZÁ-Ú]/.test(word)).slice(0, 2).map(word => word[0]).join('').toUpperCase()
}
