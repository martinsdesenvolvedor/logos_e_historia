/** Glossário · regras puras (mesmas do backend): índice A–Z sem acentos, ordem alfabética do português e pesquisa
 * tolerante em termo, nomes alternativos, sinônimos e definição. Testadas em tests/glossary.test.mjs. */
import { fold } from './encyclopedia.js'

export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

/** Ágape → A, Êxodo → E; números e símbolos → '#'. */
export function initialOf(term) {
  const first = fold(term).trim().charAt(0).toUpperCase()
  return first >= 'A' && first <= 'Z' ? first : '#'
}

export const sortKey = term => fold(term).trim()
export const compareTerms = (a, b) => (sortKey(a.term) < sortKey(b.term) ? -1 : sortKey(a.term) > sortKey(b.term) ? 1 : (a.id ?? 0) - (b.id ?? 0))

const haystack = item => fold([item.term, ...(item.names || []), item.summary].filter(Boolean).join(' \n'))

/** Mesmo contrato de /api/glossary/ (sem paginação): q, letra, area, periodo, destaque. */
export function filterGlossary(items, { q = '', letra = '', area = '', periodo = '', destaque = '' } = {}, { withLetter = true } = {}) {
  let out = [...items]
  for (const word of fold(q).split(/\s+/).filter(Boolean)) out = out.filter(i => haystack(i).includes(word))
  if (area) out = out.filter(i => (i.area_slugs || []).includes(area))
  if (periodo) out = out.filter(i => i.period?.slug === periodo)
  if (destaque) out = out.filter(i => i.featured)
  const letter = String(letra).toUpperCase()
  if (withLetter && (LETTERS.includes(letter) || letter === '#')) out = out.filter(i => initialOf(i.term) === letter)
  out.sort(compareTerms)
  return { count: out.length, results: out }
}

/** Contagem real por letra (com os filtros, exceto a letra): letras sem termos ficam identificadas como vazias. */
export function letterCounts(items, params = {}) {
  const { results } = filterGlossary(items, params, { withLetter: false })
  const counts = Object.fromEntries(LETTERS.map(l => [l, 0]))
  results.forEach(i => { const l = initialOf(i.term); counts[l] = (counts[l] || 0) + 1 })
  return [...LETTERS.map(letter => ({ letter, count: counts[letter] })), ...(counts['#'] ? [{ letter: '#', count: counts['#'] }] : [])]
}
