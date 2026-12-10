/** Utilitários de paginação compartilhados pelo site público e pelo painel (a paginação é sempre do backend). */

/** Sequência de páginas visíveis: 1 … 4 5 6 … 20 ('gap' marca reticências). */
export function pageWindow(page, pages, span = 1) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const start = Math.max(2, page - span)
  const end = Math.min(pages - 1, page + span)
  const items = [1]
  if (start > 2) items.push('gap-start')
  for (let n = start; n <= end; n += 1) items.push(n)
  if (end < pages - 1) items.push('gap-end')
  items.push(pages)
  return items
}

/** Intervalo exibido (1-based) e total de páginas. */
export function pageRange(page, pageSize, count) {
  const pages = Math.max(1, Math.ceil(count / pageSize))
  const from = count ? (page - 1) * pageSize + 1 : 0
  const to = Math.min(count, page * pageSize)
  return { pages, from, to }
}

/** Página lida da URL: inteiro >= 1 (valores inválidos voltam para 1). */
export function readPage(value) {
  const n = Number.parseInt(value || '1', 10)
  return Number.isFinite(n) && n > 0 ? n : 1
}

/**
 * Parâmetros da URL atual (window.location), não os do hook do roteador, que podem estar defasados
 * num efeito atrasado (ex.: debounce da pesquisa logo após "Limpar filtros").
 */
export const liveParams = () => new URLSearchParams(window.location.search)
export const liveParam = key => liveParams().get(key) || ''

/** Aplica alterações sobre a URL atual; por padrão volta à primeira página. */
export function withChanges(changes, { keepPage = false } = {}) {
  const next = liveParams()
  Object.entries(changes).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)))
  if (!keepPage && !('pagina' in changes)) next.delete('pagina')
  return next
}
