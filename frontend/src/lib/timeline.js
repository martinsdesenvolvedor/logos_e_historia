/**
 * Linha do tempo · utilitários puros (sem JSX nem imagens), espelhando as regras do servidor (articles/timeline.py):
 * sem ano zero, século e década cobrem todo o intervalo, “c.” amplia ± 10 anos, datas desconhecidas não são posicionadas.
 * Testados em tests/timeline.test.mjs.
 */
import { fold } from './encyclopedia.js'

const ROMAN = [['M', 1000], ['CM', 900], ['D', 500], ['CD', 400], ['C', 100], ['XC', 90], ['L', 50], ['XL', 40], ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]]
export const roman = n => ROMAN.reduce((acc, [sym, val]) => { while (n >= val) { acc += sym; n -= val } return acc }, '')
const APPROX = 10

export const astro = year => (year > 0 ? year : year + 1)
export const centuryOf = year => { const n = Math.floor((Math.abs(year) - 1) / 100) + 1; return year > 0 ? n : -n }
export const centuryYears = n => (n > 0 ? [(n - 1) * 100 + 1, n * 100] : [n * 100, -((-n - 1) * 100 + 1)])
export const centuryLabel = n => `Século ${roman(Math.abs(n))}${n < 0 ? ' a.C.' : ''}`
export const decadeLabel = d => (d < 0 ? `Década de ${-d} a.C.` : `Década de ${d}`)
export const millenniumOf = century => (century > 0 ? Math.ceil(century / 10) : -Math.ceil(-century / 10))
export const millenniumLabel = m => `${roman(Math.abs(m))} milênio${m < 0 ? ' a.C.' : ''}`
export const yearLabel = y => (y < 0 ? `${-y} a.C.` : y < 1000 ? `${y} d.C.` : String(y))

/** Faixa [início, fim] em anos astronômicos coberta por uma data histórica (precisão e incerteza). Desconhecida → null. */
export function bounds(date) {
  if (!date?.year) return null
  const y = date.year
  let first = y
  let last = y
  if (date.precision === 'century') [first, last] = centuryYears(centuryOf(y))
  else if (date.precision === 'decade') { const d = Math.abs(y) - (Math.abs(y) % 10); [first, last] = y > 0 ? [Math.max(1, d), d + 9] : [-(d + 9), -Math.max(1, d)] }
  let lo = astro(first)
  let hi = astro(last)
  if (date.approx) { lo -= APPROX; hi += APPROX }
  return [lo, hi]
}

/** Faixa total do marco (início → término; se só um for conhecido, ele mesmo). */
export function itemSpan(item) {
  const a = bounds(item.start)
  const b = bounds(item.end)
  if (!a && !b) return null
  return [(a || b)[0], (b || a)[1]]
}

const markerKey = item => { const d = item.start?.year ? item.start : item.end; const s = bounds(d); return s ? s[0] + (d.approx ? APPROX : 0) : null }

/** Filtros e ordenação no mesmo contrato de /api/timeline/ (usado pelo modelo do ensaio). Sem data → fora da cronologia. */
export function filterTimeline(items, { q = '', periodo = '', area = '', tipo = '', seculo = '', de = '', ate = '', ordem = '' } = {}) {
  const words = fold(q).split(/\s+/).filter(Boolean)
  let lo = Number(de) || null
  let hi = Number(ate) || null
  if (Number(seculo)) [lo, hi] = centuryYears(Number(seculo))
  let out = items.filter(item => itemSpan(item))
  out = out.filter(i => words.every(w => fold(`${i.title} ${i.summary || ''} ${i.period?.name || ''} ${i.type_label || ''}`).includes(w)))
  if (periodo) out = out.filter(i => i.period?.slug === periodo)
  if (area) out = out.filter(i => (i.area_slugs || []).includes(area))
  if (tipo === 'personagem') out = out.filter(i => i.type === 'person')
  else if (tipo === 'nascimento' || tipo === 'falecimento') out = out.filter(i => i.type === 'person' && i.marker === (tipo === 'nascimento' ? 'birth' : 'death'))
  else if (tipo) out = out.filter(i => i.type === 'event' && i.kind === tipo)
  if (lo) out = out.filter(i => itemSpan(i)[1] >= astro(lo))
  if (hi) out = out.filter(i => itemSpan(i)[0] <= astro(hi))
  const cmp = (a, b) => markerKey(a) - markerKey(b) || a.title.localeCompare(b.title, 'pt-BR') || (a.type === 'person') - (b.type === 'person') || a.id - b.id
  out = [...out].sort(ordem === 'recentes' ? (a, b) => cmp(b, a) : cmp)
  return { count: out.length, next: null, previous: null, results: out }
}

/** Escala de navegação (séculos com marcos; décadas do século escolhido) a partir do início de cada marco. */
export function scaleOf(items, seculo) {
  const years = items.map(i => (i.start?.year ? i.start : i.end)?.year).filter(Boolean)
  const centuries = {}
  years.forEach(y => { centuries[centuryOf(y)] = (centuries[centuryOf(y)] || 0) + 1 })
  const out = { total: years.length, centuries: Object.entries(centuries).map(([c, count]) => ({ century: Number(c), count, from: centuryYears(Number(c))[0], to: centuryYears(Number(c))[1] })).sort((a, b) => a.century - b.century) }
  if (Number(seculo)) {
    const [first, last] = centuryYears(Number(seculo))
    const decades = {}
    years.filter(y => y >= first && y <= last).forEach(y => { const d = y > 0 ? y - (y % 10) : -((-y) - ((-y) % 10)); decades[d] = (decades[d] || 0) + 1 })
    out.decades = Object.entries(decades).map(([d, count]) => ({ decade: Number(d), count })).sort((a, b) => a.decade - b.decade)
  }
  return out
}

/** Agrupa marcos consecutivos que compartilham o mesmo marcador de data (acontecimentos simultâneos). */
export function groupByDate(items) {
  const groups = []
  items.forEach(item => {
    const label = item.date?.label || ''
    const last = groups[groups.length - 1]
    if (last && last.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  })
  return groups
}

/** Século anterior e seguinte com marcos (navegação sem grandes deslocamentos). */
export function neighbors(centuries, current) {
  const list = centuries.map(c => c.century)
  const i = list.indexOf(Number(current))
  if (i < 0) return { prev: null, next: list[0] ?? null }
  return { prev: list[i - 1] ?? null, next: list[i + 1] ?? null }
}

/** Século de referência de um registro (para “Ver na linha do tempo”); sem data conhecida → null (sem link). */
export function timelineHref(kind, slug, date) {
  if (!date?.year) return null
  return `/linha-do-tempo?seculo=${centuryOf(date.year)}&foco=${kind}-${slug}`
}
