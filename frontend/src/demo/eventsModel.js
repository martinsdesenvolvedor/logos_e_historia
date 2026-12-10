/**
 * EVENTOS HISTÓRICOS — MODELO DEMONSTRATIVO (somente ensaio; build com VITE_HOME_DEMO=1).
 * Reproduz as páginas 3–4 do PDF dos módulos com as imagens do esboço. Nada é gravado no banco nem publicado.
 * Os textos são marcadores editoriais; as datas usam apenas a precisão de século (sem datas exatas inventadas);
 * as relações entre eventos são marcadas como “relacionado” (sem afirmar causalidade). Sem fontes inventadas.
 * Todas as imagens são ilustrações contextuais e assim aparecem na legenda.
 */
import { filterEvents } from '../lib/encyclopedia'
import destaqueRomano from './img/evento-destaque-mundo-romano.webp'
import cardConcilios from './img/evento-card-concilios.webp'
import cardReforma from './img/evento-card-reforma.webp'
import cardRomano from './img/evento-card-cristianismo-romano.webp'
import reformaPanorama from './img/evento-reforma-panorama.webp'
import linhaTempo from './img/linha-do-tempo.webp'
import { perAgostinho, perCalvino, perLutero, portraitInfo } from './portraits'

const CREDIT = 'crédito e procedência no registro definitivo'
const img = (url, alt, width, height) => ({ url, srcset: '', alt, width, height, credit: CREDIT, ...portraitInfo(url) })
const century = (n, bc = false) => ({ label: `século ${['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI'][n]}${bc ? ' a.C.' : ''}`, year: (bc ? -1 : 1) * ((n - 1) * 100 + 1), precision: 'century', approx: false })
const range = (a, b) => [...new Set([a.label, b.label])].join(' – ')

export const DEMO_EVENT_PERIODS = [
  { id: -11, slug: 'antiguidade', name: 'Antiguidade', eyebrow: 'ANTIGUIDADE', events_count: 2 },
  { id: -12, slug: 'antiguidade-tardia', name: 'Antiguidade tardia', eyebrow: 'ANTIGUIDADE TARDIA', events_count: 1 },
  { id: -13, slug: 'reforma', name: 'Reforma', eyebrow: 'REFORMA', events_count: 1 },
]
export const DEMO_KINDS = [
  { value: 'context', label: 'Contexto histórico', count: 1 },
  { value: 'council', label: 'Concílio ou sínodo', count: 1 },
  { value: 'religious', label: 'Movimento religioso', count: 2 },
]
const period = slug => { const p = DEMO_EVENT_PERIODS.find(item => item.slug === slug); return { id: p.id, slug: p.slug, name: p.name, eyebrow: p.eyebrow } }
const kindLabel = value => DEMO_KINDS.find(k => k.value === value).label

const TEXT = {
  historical_context: '<p>Apresentação das circunstâncias e dos debates históricos que ajudam o leitor a compreender o acontecimento. A precisão das datas e das fontes é responsabilidade editorial.</p>',
  development: '<p>Organizar causas e consequências com referências verificáveis, ligando personagens, documentos e artigos de estudo.</p>',
}
const base = { featured: false, areas: ['Teologia e História da Igreja'], image_kind: 'illustrative', image_kind_label: 'Imagem ilustrativa', causes: '', consequences: '', significance: '', geographic_context: '', seo_title: '', seo_description: '', people: [], events: [], articles: [], themes: [], books: [], references: { cited: [], primary: [], further: [] }, demo: true }

const EVENTS = [
  { ...base, id: -1, slug: 'o-mundo-romano-e-o-cristianismo', title: 'O mundo romano e o cristianismo', featured: true, kind: 'context', summary: 'Estudos sobre a Antiguidade e a formação das comunidades cristãs.', period: period('antiguidade'), start: century(1), end: century(4), location: 'Império Romano', image: img(destaqueRomano, 'Arcos romanos ao entardecer (ilustração)', 950, 362), card_image: img(cardRomano, 'Arcos romanos e o Coliseu ao entardecer (ilustração)', 493, 143), published_at: '2026-12-04T10:00:00' },
  { ...base, id: -2, slug: 'concilios-cristaos', title: 'Concílios cristãos', kind: 'council', summary: 'Assembleias que marcaram a formação das tradições cristãs.', period: period('antiguidade-tardia'), start: century(4), end: century(5), location: 'Império Romano', image: img(cardConcilios, 'Livros antigos de história e patrística (ilustração)', 493, 143), published_at: '2026-12-04T09:00:00' },
  { ...base, id: -3, slug: 'reforma-protestante', title: 'Reforma Protestante', kind: 'religious', summary: 'Contexto, acontecimentos e consequências de um movimento que transformou a cristandade ocidental.', period: period('reforma'), start: century(16), end: century(16), location: 'Europa', geographic_context: 'contexto regional', image: img(reformaPanorama, 'Pergaminho enrolado com selo de cera (ilustração)', 1153, 306), card_image: img(cardReforma, 'Pergaminho com selo de cera (ilustração)', 493, 143), published_at: '2026-12-04T08:00:00' },
  { ...base, id: -4, slug: 'cristianismo-no-mundo-romano', title: 'Cristianismo no mundo romano', kind: 'religious', summary: 'As comunidades cristãs nos primeiros séculos, no contexto do Império Romano.', period: period('antiguidade'), start: century(1), end: century(4), location: 'Império Romano', image: img(cardRomano, 'Arcos romanos e o Coliseu ao entardecer (ilustração)', 493, 143), published_at: '2026-12-04T07:00:00' },
].map(e => ({ ...e, ...TEXT, kind_label: kindLabel(e.kind), range: range(e.start, e.end), url: `/eventos/${e.slug}` }))

const PEOPLE = {
  'martinho-lutero': { id: -1, slug: 'martinho-lutero', name: 'Martinho Lutero', url: '/personagens/martinho-lutero', image: img(perLutero, 'Retrato ilustrativo de Martinho Lutero', 382, 270) },
  'joao-calvino': { id: -2, slug: 'joao-calvino', name: 'João Calvino', url: '/personagens/joao-calvino', image: img(perCalvino, 'Retrato ilustrativo de João Calvino', 382, 270) },
  'agostinho-de-hipona': { id: -3, slug: 'agostinho-de-hipona', name: 'Agostinho de Hipona', url: '/personagens/agostinho-de-hipona', image: img(perAgostinho, 'Retrato ilustrativo de Agostinho de Hipona', 382, 270) },
}
/** Vínculos demonstrativos evento ↔ personagem (sem papéis afirmados além do óbvio). */
const LINKS = [['reforma-protestante', 'martinho-lutero', 'reformador'], ['reforma-protestante', 'joao-calvino', 'reformador'], ['cristianismo-no-mundo-romano', 'agostinho-de-hipona', '']]
const RELATED = [['concilios-cristaos', 'cristianismo-no-mundo-romano'], ['o-mundo-romano-e-o-cristianismo', 'cristianismo-no-mundo-romano'], ['o-mundo-romano-e-o-cristianismo', 'concilios-cristaos']]

/** Conexões históricas da listagem (PDF p. 3): módulos futuros aparecem como “Em breve”, nunca como link quebrado. */
export const DEMO_CONNECTIONS = [
  { key: 'personagens', eyebrow: 'PERSONAGENS', title: 'Autores cristãos antigos', to: '/personagens?periodo=cristianismo-antigo', image: PEOPLE['agostinho-de-hipona'].image },
  { key: 'documentos', eyebrow: 'DOCUMENTOS', title: 'Fontes e concílios', to: '/documentos', image: img(cardConcilios, '', 493, 143) },
  { key: 'cronologia', eyebrow: 'CRONOLOGIA', title: 'Explore a linha do tempo', image: img(linhaTempo, '', 600, 417) },
]
/** Módulos ainda não implantados exibidos em “Continue explorando” do detalhe (PDF p. 4). */
export const DEMO_FUTURE = [
  { key: 'cronologia', kind: 'Cronologia', title: 'Linha do tempo', image: img(linhaTempo, '', 600, 417) },
  { key: 'documentos', kind: 'Fonte', title: 'Documentos históricos', to: '/documentos', image: img(cardReforma, '', 493, 143) }, // módulo implantado (Etapa E)
]

const card = e => { const { historical_context, causes, development, consequences, significance, people, events, articles, themes, books, references, ...rest } = e; return { ...rest, image: e.card_image || e.image } } // eslint-disable-line no-unused-vars

/** Mesmo formato da API pública (/events/?q=&periodo=&tipo=&ordem=); os cartões usam a imagem de cartão do esboço. */
export function demoEventList(params = {}) {
  const data = filterEvents(EVENTS, params)
  return { ...data, results: data.results.map(e => (e.featured && !params.q && !params.periodo && !params.tipo && !params.ordem ? e : card(e))) }
}

export function demoEvent(slug) {
  const event = EVENTS.find(e => e.slug === slug)
  if (!event) return null
  const related = RELATED.filter(pair => pair.includes(slug)).map(pair => card(EVENTS.find(e => e.slug === pair.find(s => s !== slug))))
  return {
    ...event,
    people: LINKS.filter(([e]) => e === slug).map(([, p, role]) => ({ ...PEOPLE[p], role, note: '' })),
    events: related.map(e => ({ ...e, relation: 'related', relation_label: 'Evento relacionado', note: '' })),
    future: DEMO_FUTURE,
  }
}

/** Eventos demonstrativos de um personagem (página do personagem no ensaio). */
export const demoPersonEvents = personSlug => LINKS.filter(([, p]) => p === personSlug).map(([e, , role]) => ({ ...card(EVENTS.find(ev => ev.slug === e)), role }))

/** Fontes do modelo da Linha do tempo (ensaio): os mesmos eventos e vínculos, sem cadastro paralelo. */
export const DEMO_EVENTS = EVENTS
export const DEMO_LINKS = LINKS
