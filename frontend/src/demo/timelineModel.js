/**
 * LINHA DO TEMPO — MODELO DEMONSTRATIVO (somente ensaio; build com VITE_HOME_DEMO=1). Página 5 do PDF dos módulos.
 * Sem cadastro paralelo: os marcos são os mesmos eventos e personagens demonstrativos das Etapas A e B, com as mesmas
 * datas (século para eventos; nascimento e morte amplamente documentados para personagens) e os mesmos vínculos.
 * Os “períodos” do modelo são faixas de anos apenas para navegação. Nada é gravado no banco.
 */
import { dateRange } from '../lib/encyclopedia'
import { filterTimeline, scaleOf } from '../lib/timeline'
import { DEMO_EVENTS, DEMO_FUTURE, DEMO_LINKS } from './eventsModel'
import { DEMO_PEOPLE } from './peopleModel'

const AREA = 'teologia-historia-igreja'
const eventItem = e => ({
  type: 'event', type_label: e.kind_label, kind: e.kind, id: e.id, slug: e.slug, title: e.title, summary: e.summary, featured: e.featured,
  image: e.card_image || e.image, period: e.period, areas: e.areas, area_slugs: [AREA], url: e.url,
  date: { label: e.start.label, range: e.range, precision: e.start.precision, approx: e.start.approx, interval: e.range !== e.start.label }, start: e.start, end: e.end,
})
const personItem = p => ({
  type: 'person', type_label: 'Personagem', kind: 'person', id: p.id - 100, slug: p.slug, title: p.name, summary: p.summary, featured: p.featured,
  image: p.image, period: p.period, areas: p.areas, area_slugs: [AREA], url: p.url,
  date: { label: p.birth.label, range: dateRange(p.birth, p.death), precision: p.birth.precision, approx: p.birth.approx, interval: true }, start: p.birth, end: p.death,
})
const ITEMS = [...DEMO_EVENTS.map(eventItem), ...DEMO_PEOPLE.map(personItem)]

/** Faixas de navegação do modelo (PDF p. 5): Antiguidade, Idade Média, Reforma, Modernidade. */
export const DEMO_ERAS = [
  { key: 'antiguidade', label: 'Antiguidade', params: { ate: '500' } },
  { key: 'idade-media', label: 'Idade Média', params: { de: '501', ate: '1500' } },
  { key: 'reforma', label: 'Reforma', params: { de: '1501', ate: '1650' } },
  { key: 'modernidade', label: 'Modernidade', params: { de: '1651' } },
].map(era => ({ ...era, count: filterTimeline(ITEMS, era.params).count }))

export const DEMO_TIMELINE_KINDS = [...new Map(DEMO_EVENTS.map(e => [e.kind, { value: e.kind, label: e.kind_label }])).values()]

/** Mesmo contrato de /api/timeline/: página de marcos + vínculos reais (do modelo) dos marcos exibidos. */
export function demoTimeline(params = {}) {
  const data = filterTimeline(ITEMS, params)
  const eventSlugs = data.results.filter(i => i.type === 'event').map(i => i.slug)
  const personSlugs = data.results.filter(i => i.type === 'person').map(i => i.slug)
  const peopleSlugs = [...new Set(DEMO_LINKS.filter(([e]) => eventSlugs.includes(e)).map(([, p]) => p))]
  const eventsLinked = [...new Set(DEMO_LINKS.filter(([, p]) => personSlugs.includes(p)).map(([e]) => e))]
  return {
    ...data,
    related: {
      people: peopleSlugs.map(s => DEMO_PEOPLE.find(p => p.slug === s)).filter(Boolean),
      events: eventsLinked.map(s => DEMO_EVENTS.find(e => e.slug === s)).map(e => ({ ...e, image: e.card_image || e.image })),
      articles: [],
      books: [],
      future: data.count ? DEMO_FUTURE.filter(f => f.key === 'documentos') : [],
    },
  }
}

const PERIODS = [...new Map(ITEMS.map(i => [i.period.slug, { ...i.period, count: ITEMS.filter(x => x.period.slug === i.period.slug).length }])).values()]
export const demoScale = seculo => ({ ...scaleOf(ITEMS, seculo), undated: 0, periods: PERIODS })
