/**
 * DOCUMENTOS HISTÓRICOS — MODELO DEMONSTRATIVO (somente ensaio; build com VITE_HOME_DEMO=1). Páginas 8–9 do PDF dos módulos.
 * Reproduz o esboço: fichas-modelo genéricas (sem documentos reais, datas, autorias, traduções ou autorizações inventadas).
 * Todas as imagens são ilustrações contextuais e assim aparecem na legenda (“não representa o documento original”).
 * Nada é gravado no banco; nenhum arquivo é oferecido para download.
 */
import { filterDocuments } from '../lib/documents'
import { DEMO_EVENTS } from './eventsModel'
import { DEMO_PEOPLE } from './peopleModel'
import destaque from './img/documentos-fontes-destaque.webp'
import cardCartas from './img/documentos-card-cartas.webp'
import cardTextos from './img/documentos-card-textos.webp'
import cardConciliares from './img/documentos-card-conciliares.webp'
import miniCartas from './img/documentos-mini-cartas.webp'
import miniTextos from './img/documentos-mini-textos.webp'
import miniContexto from './img/documentos-mini-contexto.webp'
import panorama from './img/documento-conciliar-panorama.webp'

const CREDIT = 'ilustração de referência do modelo'
const img = (url, alt, width, height) => ({ url, srcset: '', alt, width, height, credit: CREDIT, kind: 'contextual', kind_label: 'Ilustração de referência', source: '' })
const TYPES = { cartas: 'Correspondência', escritos: 'Escritos', atas: 'Atas e decisões' }
const type = key => ({ type: { name: TYPES[key], slug: key } })
const PLACE = text => `<p>${text}</p>`
const base = {
  featured: false, original_title: '', author: '', authorship_label: '', language: '', start: null, end: null, range: '', period: null, areas: [], area_slugs: [],
  availability: ['comentado'], alternative_titles: [], place_of_origin: '', author_person: null, origin_event: null, citation_unit: '', numbering: '',
  introduction: '', historical_context: '', structure: '', significance: '', reception: '', commentary: '', notes: '',
  provenance: {}, rights: [], original_text: null, transcription: null, translation: null, withheld: [], file: null,
  documents: [], people: [], events: [], terms: [], articles: [], themes: [], books: [], references: {}, demo: true,
}

const DOCS = [
  { ...base, ...type('cartas'), id: -1, slug: 'cartas-historicas', title: 'Cartas históricas', summary: 'Contexto, autoria e transmissão de correspondências e testemunhos.', image: img(cardCartas, 'Pergaminho com selo de cera (ilustração de referência)', 493, 140), introduction: PLACE('Ficha-modelo de correspondência: autoria, data, procedência e direitos virão do cadastro definitivo.') },
  { ...base, ...type('escritos'), id: -2, slug: 'textos-cristaos-antigos', title: 'Textos cristãos antigos', summary: 'Escritos e tradições com fontes primárias comentadas.', image: img(cardTextos, 'Livro antigo aberto com marcador vermelho (ilustração de referência)', 493, 140), introduction: PLACE('Ficha-modelo de escritos antigos: edição consultada, tradução e notas virão do cadastro definitivo.') },
  {
    ...base, ...type('atas'), id: -3, slug: 'documento-conciliar', title: 'Documento conciliar', featured: true,
    summary: 'Modelo de ficha de fonte primária: o título definitivo virá do cadastro.',
    author: 'Identificada ou atribuída', range: 'Data ou intervalo documentado', language: 'Original e tradução',
    provenance: { repository: 'Acervo / edição / identificador' }, rights: [{ aspect: 'original', label: 'Situação', status_label: 'Licença e acesso verificados', public: false }],
    image: img(panorama, 'Pergaminho enrolado com selo de cera sobre mesa de estudo (ilustração de referência)', 1153, 275),
    card_image: img(cardConciliares, 'Lombadas de livros antigos de história e patrística (ilustração de referência)', 493, 140),
    introduction: PLACE('Área de leitura do documento, organizada de acordo com a edição, o idioma e os direitos de uso. A transcrição, a tradução e as notas devem manter identificação editorial e fontes separadas.'),
    historical_context: PLACE('Fonte, edição e licença aparecem quando devidamente cadastradas.'),
    transcription: { html: PLACE('Transcrição identificada (responsável, edição utilizada e licença) — exibida somente com direitos verificados.'), author: 'Responsável pela transcrição', license: 'Licença verificada' },
    translation: { html: PLACE('Tradução em português identificada (histórica, moderna ou própria do portal) — exibida somente com direitos verificados.'), kind_label: 'Tradução', author: 'Tradutor ou edição', license: 'Licença verificada' },
    notes: PLACE('Notas explicativas e comentários editoriais separados do texto do documento.'),
  },
].map(d => ({ ...d, url: `/documentos/${d.slug}`, card_image: d.card_image || d.image }))

const RELATIONS = { 'documento-conciliar': { events: ['concilios-cristaos'], people: ['agostinho-de-hipona'] } }

const card = d => ({ ...d, image: d.card_image })

/** Coluna “Explore as fontes” do esboço (p. 8): filtros por tipo, com as miniaturas do modelo. */
export const DEMO_SOURCES = [
  { key: 'cartas', eyebrow: 'CARTAS', title: 'Correspondências e testemunhos', image: img(miniCartas, '', 111, 80), to: '/documentos?tipo=cartas' },
  { key: 'escritos', eyebrow: 'TEXTOS', title: 'Escritos e tradições', image: img(miniTextos, '', 111, 80), to: '/documentos?tipo=escritos' },
  { key: 'atas', eyebrow: 'CONTEXTO', title: 'Atas e decisões', image: img(miniContexto, '', 111, 80), to: '/documentos?tipo=atas' },
]
/** Painel principal do esboço: apresentação editorial do módulo (não é um documento). */
export const DEMO_FEATURE = { eyebrow: 'FONTES PRIMÁRIAS', title: 'A história em suas fontes', text: 'Textos, cartas e testemunhos com procedência e contexto editorial.', cta: 'Explorar documentos', image: img(destaque, 'Pergaminho enrolado com selo de cera ao lado de livro antigo (ilustração de referência)', 950, 360) }

/** Mesmo contrato de /api/documents/ e /api/documents/index/. */
export const demoDocumentList = params => { const data = filterDocuments(DOCS, params); return { ...data, results: data.results.map(card) } }
export function demoDocumentIndex() {
  return {
    total: DOCS.length, types: Object.entries(TYPES).map(([slug, name]) => ({ name, slug, count: 1 })), periods: [], areas: [], centuries: [], languages: [],
    availability: [{ slug: 'comentado', label: 'Documento comentado', count: DOCS.length }], featured: null,
  }
}

export function demoDocument(slug) {
  const doc = DOCS.find(d => d.slug === slug)
  if (!doc) return null
  const rel = RELATIONS[slug] || {}
  const people = Object.fromEntries(DEMO_PEOPLE.map(p => [p.slug, p]))
  const events = Object.fromEntries(DEMO_EVENTS.map(e => [e.slug, e]))
  return {
    ...doc,
    events: (rel.events || []).filter(s => events[s]).map(s => ({ ...events[s], image: events[s].card_image || events[s].image, note: '' })),
    people: (rel.people || []).filter(s => people[s]).map(s => ({ ...people[s], note: '' })),
    documents: DOCS.filter(d => d.slug !== slug).slice(0, 2).map(card),
  }
}

export const DEMO_DOCUMENTS = DOCS
