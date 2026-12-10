import assert from 'node:assert/strict'
import test from 'node:test'
import { centuryOf, documentActions, filterDocuments, formatBytes, hasReferences, readingTabs } from '../src/lib/documents.js'

const d = (id, title, extra = {}) => ({ id, title, summary: '', availability: [], area_slugs: [], ...extra })
const rows = [
  d(1, 'Teses de Wittenberg', { type: { slug: 'tratado', name: 'Tratado' }, language: 'Latim', start: { year: 1517 }, availability: ['integral', 'comentado'] }),
  d(2, 'Símbolo Apostólico', { type: { slug: 'credo', name: 'Credo' }, language: 'latim', start: { year: -1 }, availability: ['externa'] }),
  d(3, 'Ata sem data', { type: { slug: 'registro', name: 'Registro histórico' }, language: 'Português', author: 'Câmara de São Paulo' }),
]

test('filtros do ensaio: pesquisa sem acentos, tipo, idioma, século (a.C. negativo), disponibilidade e ordens', () => {
  assert.deepEqual(filterDocuments(rows, { q: 'simbolo' }).results.map(r => r.id), [2])
  assert.deepEqual(filterDocuments(rows, { q: 'camara sao paulo' }).results.map(r => r.id), [3])
  assert.deepEqual(filterDocuments(rows, { idioma: 'LATIM' }).results.map(r => r.id), [1, 2])
  assert.deepEqual(filterDocuments(rows, { seculo: '16' }).results.map(r => r.id), [1])
  assert.deepEqual(filterDocuments(rows, { seculo: '-1' }).results.map(r => r.id), [2])
  assert.deepEqual(filterDocuments(rows, { disponibilidade: 'externa' }).results.map(r => r.id), [2])
  assert.deepEqual(filterDocuments(rows, { ordem: 'cronologica' }).results.map(r => r.id), [2, 1, 3]) // sem data ao final
  assert.deepEqual(filterDocuments(rows, { ordem: 'alfabetica' }).results.map(r => r.id), [3, 2, 1])
  assert.equal(centuryOf(1517), 16)
  assert.equal(centuryOf(-1), 1)
})

test('abas e ações só existem com conteúdo e função; arquivo só quando autorizado pela API', () => {
  const ficha = { introduction: '<p> </p>', provenance: { source_url: 'https://acervo.test/x' }, references: { further: [{ id: 1 }] } }
  assert.deepEqual(readingTabs(ficha), [])
  assert.deepEqual(documentActions(ficha).map(a => a.key), ['fonte'])
  const full = {
    historical_context: '<p>Contexto</p>', transcription: { html: '<p>PAVLVS</p>' }, translation: { html: '<p>Paulo</p>' }, notes: '<p>Nota</p>',
    references: { studied: [{ id: 1 }] }, file: { url: '/api/documents/x/arquivo/', download_url: '/api/documents/x/arquivo/?download=1' }, provenance: {},
  }
  assert.deepEqual(readingTabs(full).map(t => t.id), ['contexto', 'transcricao', 'traducao', 'notas'])
  assert.equal(hasReferences(full), true) // referências ao final, fora das abas
  assert.equal(hasReferences(ficha), false) // leitura complementar não é fonte citada
  assert.deepEqual(documentActions(full).map(a => a.key), ['ver', 'baixar', 'transcricao', 'traducao'])
  assert.deepEqual(documentActions({ ...full, file: null, transcription: null }).map(a => a.key), ['traducao'])
  assert.equal(formatBytes(2621440), '2,5 MB')
})
