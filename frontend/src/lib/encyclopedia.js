/**
 * Enciclopédia · utilitários puros (sem JSX nem imagens) compartilhados por Eventos, Personagens, Home e modelo do ensaio.
 * Testados em tests/encyclopedia.test.mjs.
 */

export const fold = text => (text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** HTML com texto visível (seções vazias não aparecem). */
export const hasText = html => (html || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0

/** “1517 – século XVI”; um só rótulo quando início e término coincidem; vazio se ambos forem desconhecidos. */
export function dateRange(start, end) {
  const labels = [start?.label, end?.label].filter(Boolean)
  return [...new Set(labels)].join(' – ')
}

export const RELATION_ORDER = [
  ['antecedent', 'Antecedentes'],
  ['consequence', 'Consequências'],
  ['related', 'Eventos relacionados'],
]

/** Agrupa os eventos relacionados pelo tipo de relação, na ordem antecedentes → consequências → relacionados; omite grupos vazios. */
export function groupRelations(events = []) {
  return RELATION_ORDER
    .map(([kind, label]) => ({ kind, label, items: events.filter(e => (e.relation || 'related') === kind) }))
    .filter(group => group.items.length > 0)
}

/** Chave cronológica comparável (mesma regra do servidor: sem ano zero; século conta pelo início). Desconhecida → null. */
export function chronoKey(date) {
  if (!date?.year) return null
  let year = date.year
  if (date.precision === 'century') year = Math.sign(year) * (Math.floor((Math.abs(year) - 1) / 100) * 100 + (year > 0 ? 1 : 100))
  const astro = year > 0 ? year : year + 1
  return astro * 10000 + (date.month || 0) * 100 + (date.day || 0)
}

/** Filtro e ordenação no mesmo contrato da API pública /events/?q=&periodo=&tipo=&ordem= (usado pelo modelo do ensaio). */
export function filterEvents(rows, { q = '', periodo = '', tipo = '', ordem = '' } = {}) {
  const words = fold(q).split(/\s+/).filter(Boolean)
  let out = rows.filter(e => words.every(w => fold(`${e.title} ${e.summary} ${e.location || ''} ${e.period?.name || ''} ${e.kind_label || ''}`).includes(w)))
  if (periodo) out = out.filter(e => e.period?.slug === periodo)
  if (tipo) out = out.filter(e => e.kind === tipo)
  const byTitle = (a, b) => a.title.localeCompare(b.title, 'pt-BR')
  if (ordem === 'cronologia') {
    out = [...out].sort((a, b) => {
      const ka = chronoKey(a.start), kb = chronoKey(b.start)
      if (ka === null || kb === null) return ka === kb ? byTitle(a, b) : ka === null ? 1 : -1
      return ka - kb || byTitle(a, b)
    })
  } else {
    out = [...out].sort((a, b) => (b.published_at || '').localeCompare(a.published_at || '') || byTitle(a, b))
  }
  return { count: out.length, next: null, previous: null, results: out }
}

/** Destaque da listagem/Home: o primeiro marcado como destaque, senão o primeiro da lista. */
export const pickFeatured = items => items.find(e => e.featured) || items[0] || null

/** Converte eventos publicados no formato do Spotlight homologado da Home (principal + até dois laterais). */
export function eventsSpotlight(events) {
  const main = pickFeatured(events)
  if (!main) return null
  const side = events.filter(e => e.id !== main.id).slice(0, 2)
  return {
    main: { kicker: 'Evento em destaque', title: main.title, text: main.range || '', cta: 'Explorar evento', ctaStyle: 'link', to: main.url, image: main.image },
    side: side.map(e => ({ title: e.title, text: e.range || '', cta: 'Conhecer evento', to: e.url, image: e.image })),
  }
}
