/**
 * PERSONAGENS HISTÓRICOS — MODELO DEMONSTRATIVO (somente ensaio; build com VITE_HOME_DEMO=1).
 * Reproduz as páginas 1–2 do PDF dos módulos com os retratos do esboço. Nada é gravado no banco nem publicado:
 * os textos são marcadores editoriais (o texto definitivo será redigido e referenciado pelo editor) e as únicas
 * informações factuais são os anos de nascimento e morte, amplamente documentados. Sem fontes inventadas.
 */
import { perAgostinho, perAquino, perCalvino, perLutero, portraitInfo } from './portraits'
import eventoRomano from './img/evento-mundo-romano.webp'
import { demoPersonEvents } from './eventsModel'

// retratos: srcset, texto alternativo, crédito e natureza da imagem; miniaturas decorativas (alt vazio) recebem só o srcset
const img = (url, alt, width = 382, height = 270) => {
  const info = portraitInfo(url)
  return { url, srcset: info.srcset || '', alt: alt && info.alt ? info.alt : alt, width, height, credit: info.credit || 'crédito e procedência no registro definitivo', kind_label: info.kind_label }
}
const year = (y, approx = false) => ({ label: `${approx ? 'c. ' : ''}${y < 0 ? `${-y} a.C.` : y < 1000 ? `${y} d.C.` : y}`, year: y, precision: 'year', approx })

export const DEMO_PERIODS = [
  { id: -1, slug: 'cristianismo-antigo', name: 'Cristianismo antigo', eyebrow: 'ANTIGUIDADE', people_count: 1, image: img(eventoRomano, '', 965, 295) },
  { id: -2, slug: 'pensamento-medieval', name: 'Pensamento medieval', eyebrow: 'IDADE MÉDIA', people_count: 1, image: img(perAquino, '') },
  { id: -3, slug: 'reforma-protestante', name: 'Reforma Protestante', eyebrow: 'REFORMA', people_count: 2, image: img(perCalvino, '') },
]
export const DEMO_AREAS = [{ id: -1, slug: 'teologia-historia-igreja', name: 'Teologia e História da Igreja', people_count: 4 }]
const period = slug => { const p = DEMO_PERIODS.find(item => item.slug === slug); return { id: p.id, slug: p.slug, name: p.name, eyebrow: p.eyebrow } }

const TEXT = {
  biography: '<p>Perfil editorial com apresentação da trajetória, ambiente histórico e principais contribuições. O texto definitivo será redigido e referenciado pelo editor.</p>',
  thought: '<p>Organização por subtítulos, ligações a artigos, eventos, documentos e obras de referência, sem interromper a leitura.</p>',
  legacy: '<p>Espaço reservado ao legado e à recepção histórica, com fontes verificadas na publicação.</p>',
}
const base = { featured: false, areas: ['Teologia e História da Igreja'], alternative_names: [], image_kind: 'artistic', image_kind_label: 'Imagem ilustrativa', historical_context: '', contributions: '', works: '', birth_place: '', death_place: '', geographic_context: '', articles: [], themes: [], books: [], references: { cited: [], primary: [], further: [] }, demo: true }

const PEOPLE = [
  { ...base, id: -1, slug: 'martinho-lutero', name: 'Martinho Lutero', featured: true, summary: 'Vida, pensamento e contexto da Reforma.', period: period('reforma-protestante'), birth: year(1483), death: year(1546), image: img(perLutero, 'Retrato ilustrativo de Martinho Lutero') },
  { ...base, id: -2, slug: 'joao-calvino', name: 'João Calvino', summary: 'Vida, pensamento e legado no contexto histórico.', period: period('reforma-protestante'), birth: year(1509), death: year(1564), image: img(perCalvino, 'Retrato ilustrativo de João Calvino') },
  { ...base, id: -3, slug: 'agostinho-de-hipona', name: 'Agostinho de Hipona', summary: 'Vida, pensamento e legado no contexto histórico.', period: period('cristianismo-antigo'), birth: year(354), death: year(430), image: img(perAgostinho, 'Retrato ilustrativo de Agostinho de Hipona') },
  { ...base, id: -4, slug: 'tomas-de-aquino', name: 'Tomás de Aquino', summary: 'Vida, pensamento e legado no contexto histórico.', period: period('pensamento-medieval'), birth: year(1225, true), death: year(1274), image: img(perAquino, 'Retrato ilustrativo de Tomás de Aquino') },
].map(p => ({ ...p, ...TEXT, url: `/personagens/${p.slug}`, image_kind_label: p.image?.kind_label || p.image_kind_label }))
const RELATED = { 'martinho-lutero': ['joao-calvino'], 'joao-calvino': ['martinho-lutero'], 'agostinho-de-hipona': ['tomas-de-aquino'], 'tomas-de-aquino': ['agostinho-de-hipona'] }

const fold = text => (text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Mesmo formato da API pública (/people/?q=&periodo=&area=&ordem=). */
export function demoList({ q = '', periodo = '', area = '', ordem = '' } = {}) {
  const words = fold(q).split(/\s+/).filter(Boolean)
  let rows = PEOPLE.filter(p => words.every(w => fold(`${p.name} ${p.period.name} ${p.areas.join(' ')}`).includes(w)))
  if (periodo) rows = rows.filter(p => p.period.slug === periodo)
  if (area) rows = rows.filter(p => DEMO_AREAS.some(a => a.slug === area && p.areas.includes(a.name)))
  rows = [...rows].sort(ordem === 'alfabetica' ? (a, b) => a.name.localeCompare(b.name, 'pt-BR') : (a, b) => Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name, 'pt-BR'))
  return { count: rows.length, next: null, previous: null, results: rows }
}

export function demoPerson(slug) {
  const person = PEOPLE.find(p => p.slug === slug)
  if (!person) return null
  return { ...person, people: (RELATED[slug] || []).map(s => PEOPLE.find(p => p.slug === s)), events: demoPersonEvents(slug) }
}

export const DEMO_PEOPLE = PEOPLE
