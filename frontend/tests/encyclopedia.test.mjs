import assert from 'node:assert/strict'
import test from 'node:test'
import { chronoKey, dateRange, eventsSpotlight, filterEvents, groupRelations, hasText, pickFeatured } from '../src/lib/encyclopedia.js'

const ev = (id, title, extra = {}) => ({ id, title, summary: '', url: `/eventos/${id}`, image: null, ...extra })

test('intervalo de datas sem repetir rótulos e vazio quando desconhecido', () => {
  assert.equal(dateRange({ label: '1517' }, { label: 'século XVI' }), '1517 – século XVI')
  assert.equal(dateRange({ label: 'século IV' }, { label: 'século IV' }), 'século IV')
  assert.equal(dateRange(null, null), '')
})

test('chave cronológica: sem ano zero, século pelo início, desconhecida nula', () => {
  assert.ok(chronoKey({ year: -1, precision: 'year' }) < chronoKey({ year: 1, precision: 'year' }))
  assert.equal(chronoKey({ year: 1550, precision: 'century' }), chronoKey({ year: 1501, precision: 'year' }))
  assert.ok(chronoKey({ year: -150, precision: 'century' }) < chronoKey({ year: -101, precision: 'year' }))
  assert.equal(chronoKey(null), null)
})

test('filtro e ordenação seguem o contrato da API (acentos, período, tipo, cronologia)', () => {
  const rows = [
    ev('a', 'Reforma Protestante', { kind: 'religious', start: { year: 1517, precision: 'year' }, period: { slug: 'reforma', name: 'Reforma' }, published_at: '2026-01-02' }),
    ev('b', 'Concílios cristãos', { kind: 'council', start: { year: 325, precision: 'year' }, period: { slug: 'antiga', name: 'Antiguidade tardia' }, published_at: '2026-01-03' }),
    ev('c', 'Sem data', { kind: 'other', start: null, published_at: '2026-01-01' }),
  ]
  assert.deepEqual(filterEvents(rows, { q: 'CONCILIOS' }).results.map(e => e.id), ['b'])
  assert.deepEqual(filterEvents(rows, { periodo: 'reforma' }).results.map(e => e.id), ['a'])
  assert.deepEqual(filterEvents(rows, { tipo: 'council' }).results.map(e => e.id), ['b'])
  assert.deepEqual(filterEvents(rows, { ordem: 'cronologia' }).results.map(e => e.id), ['b', 'a', 'c'])
  assert.deepEqual(filterEvents(rows).results.map(e => e.id), ['b', 'a', 'c'])
  assert.equal(filterEvents(rows, { q: 'inexistente' }).count, 0)
})

test('relações agrupadas na ordem antecedentes → consequências → relacionados, sem grupos vazios', () => {
  const groups = groupRelations([ev('x', 'X', { relation: 'related' }), ev('y', 'Y', { relation: 'antecedent' })])
  assert.deepEqual(groups.map(g => [g.kind, g.items.map(i => i.id)]), [['antecedent', ['y']], ['related', ['x']]])
  assert.deepEqual(groupRelations([]), [])
})

test('destaque e composição da Home a partir de eventos publicados', () => {
  const rows = [ev('a', 'A', { range: '1517' }), ev('b', 'B', { featured: true }), ev('c', 'C'), ev('d', 'D')]
  assert.equal(pickFeatured(rows).id, 'b')
  const spot = eventsSpotlight(rows)
  assert.equal(spot.main.to, '/eventos/b')
  assert.deepEqual(spot.side.map(s => s.title), ['A', 'C'])
  assert.equal(eventsSpotlight([]), null)
  assert.equal(hasText('<p> </p>'), false)
  assert.equal(hasText('<p>Texto</p>'), true)
})
