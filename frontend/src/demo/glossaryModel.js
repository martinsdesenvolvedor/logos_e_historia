/**
 * GLOSSÁRIO — MODELO DEMONSTRATIVO (somente ensaio; build com VITE_HOME_DEMO=1). Páginas 6–7 do PDF dos módulos.
 * Termos, definições breves e imagens do próprio esboço; os textos longos são marcadores editoriais do modelo.
 * Sem etimologias, fontes ou datas inventadas (seções sem conteúdo não aparecem). Nada é gravado no banco.
 * Todas as imagens são ilustrações conceituais e assim aparecem na legenda.
 */
import { filterGlossary, letterCounts } from '../lib/glossary'
import { DEMO_EVENTS } from './eventsModel'
import { DEMO_PEOPLE } from './peopleModel'
import hermeneuticaDestaque from './img/glossario-hermeneutica-destaque.webp'
import hermeneuticaPanorama from './img/glossario-hermeneutica-panorama.webp'
import exegese from './img/glossario-exegese.webp'
import patristica from './img/glossario-patristica.webp'
import concilio from './img/glossario-concilio.webp'
import estudoInterpretacao from './img/glossario-estudo-interpretacao.webp'
import estudoTradicoes from './img/glossario-estudo-tradicoes.webp'

const CREDIT = 'crédito e procedência no registro definitivo'
const img = (url, alt, width, height) => ({ url, srcset: '', alt, width, height, credit: CREDIT })
const AREAS = { biblicos: 'Estudos Bíblicos', teologia: 'Teologia', historia: 'História da Igreja' }
const area = key => ({ areas: [AREAS[key]], area_slugs: [key === 'biblicos' ? 'estudos-biblicos' : key === 'teologia' ? 'teologia' : 'historia-da-igreja'] })
const TEXT = {
  explanation: '<p>Explicações acessíveis, referências verificadas e conexões com estudos publicados. O glossário não substitui a leitura das fontes.</p>',
  context: '<p>A ficha editorial apresenta definição, distinções conceituais e exemplos de uso, com as fontes indicadas na publicação.</p>',
}
const base = { featured: false, period: null, names: [], alternative_names: [], synonyms: [], image_kind: 'conceptual', image_kind_label: 'Ilustração conceitual', etymology: '', application: '', examples: '', seo_title: '', seo_description: '', terms: [], articles: [], themes: [], people: [], events: [], books: [], references: { cited: [], primary: [], further: [] }, demo: true, ...TEXT }

const TERMS = [
  { ...base, ...area('biblicos'), id: -1, slug: 'hermeneutica', term: 'Hermenêutica', featured: true, summary: 'Princípios e métodos de interpretação de textos, especialmente das Escrituras.', card_image: img(hermeneuticaDestaque, 'Livro aberto sobre mesa de estudo, com ruínas romanas ao fundo (ilustração)', 343, 252), image: img(hermeneuticaPanorama, 'Livro antigo aberto ao lado de volumes de história, patrística e hermenêutica (ilustração)', 1153, 306), application: '<p>Explicações acessíveis e conexões com estudos publicados, aplicadas à leitura de textos.</p>' },
  { ...base, ...area('biblicos'), id: -2, slug: 'exegese', term: 'Exegese', summary: 'Análise e interpretação de textos.', image: img(exegese, 'Livro aberto com marcador vermelho (ilustração)', 157, 212) },
  { ...base, ...area('teologia'), id: -3, slug: 'patristica', term: 'Patrística', summary: 'Estudos dos autores cristãos antigos.', image: img(patristica, 'Lombadas de livros antigos de teologia, história e patrística (ilustração)', 157, 212) },
  { ...base, ...area('historia'), id: -4, slug: 'concilio', term: 'Concílio', summary: 'Assembleias e decisões eclesiásticas.', image: img(concilio, 'Luz dourada sobre construção antiga (ilustração)', 157, 212) },
].map(t => ({ ...t, initial: t.term.normalize('NFD').charAt(0).toUpperCase(), url: `/glossario/${t.slug}`, card_image: t.card_image || t.image }))

/** Vínculos do modelo: termo ↔ termo; termo → personagem/evento demonstrativos (sem afirmar nada além do óbvio). */
const RELATED = [['hermeneutica', 'exegese'], ['patristica', 'concilio']]
const PEOPLE_LINKS = [['patristica', 'agostinho-de-hipona']]
const EVENT_LINKS = [['concilio', 'concilios-cristaos'], ['patristica', 'cristianismo-no-mundo-romano']]

export const DEMO_GLOSSARY_AREAS = Object.entries(AREAS).map(([key, name]) => ({ name, slug: area(key).area_slugs[0], count: TERMS.filter(t => t.areas.includes(name)).length }))
/** “Estudos relacionados” do esboço (p. 6): módulos e artigos ainda não publicados aparecem sem link. */
export const DEMO_STUDIES = [
  { id: -1, eyebrow: 'ESTUDOS BÍBLICOS', title: 'Interpretação das Escrituras', image: img(estudoInterpretacao, '', 111, 80) },
  { id: -2, eyebrow: 'TEOLOGIA', title: 'Tradições e pensamento', image: img(estudoTradicoes, '', 111, 80) },
]

const card = t => { const { explanation, etymology, context, application, examples, terms, articles, themes, people, events, books, references, ...rest } = t; return { ...rest, image: t.card_image } } // eslint-disable-line no-unused-vars

/** Mesmo contrato de /api/glossary/ e /api/glossary/index/. */
export const demoGlossaryList = params => { const data = filterGlossary(TERMS, params); return { ...data, results: data.results.map(card) } }
export function demoGlossaryIndex(params = {}) {
  const featured = TERMS.find(t => t.featured)
  return { total: TERMS.length, letters: letterCounts(TERMS, params), areas: DEMO_GLOSSARY_AREAS, periods: [], featured: { ...card(featured), studies: [] } }
}

export function demoTerm(slug) {
  const term = TERMS.find(t => t.slug === slug)
  if (!term) return null
  const people = Object.fromEntries(DEMO_PEOPLE.map(p => [p.slug, p]))
  const events = Object.fromEntries(DEMO_EVENTS.map(e => [e.slug, e]))
  return {
    ...term,
    terms: RELATED.filter(pair => pair.includes(slug)).map(pair => card(TERMS.find(t => t.slug === pair.find(s => s !== slug)))),
    people: PEOPLE_LINKS.filter(([t]) => t === slug).map(([, p]) => ({ ...people[p], note: '' })),
    events: EVENT_LINKS.filter(([t]) => t === slug).map(([, e]) => ({ ...events[e], image: events[e].card_image || events[e].image, note: '' })),
    future: [{ key: 'documentos', kind: 'Fonte', title: 'Documentos históricos', to: '/documentos', image: img(estudoTradicoes, '', 111, 80) }], // módulo implantado (Etapa E)
  }
}

export const DEMO_TERMS = TERMS
