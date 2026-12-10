import assert from 'node:assert/strict'
import test from 'node:test'
import { bounds, centuryLabel, centuryOf, centuryYears, decadeLabel, filterTimeline, groupByDate, itemSpan, millenniumOf, neighbors, scaleOf, timelineHref, yearLabel } from '../src/lib/timeline.js'

const y = (year, precision = 'year', approx = false) => ({ year, precision, approx })
const item = (id, title, start, end = null, extra = {}) => ({ id, title, type: 'event', kind: 'religious', start, end, date: { label: start ? String(start.year) : '' }, ...extra })

test('séculos, décadas e milênios sem ano zero (transição 1 a.C. → 1 d.C.)', () => {
  assert.equal(centuryOf(1), 1)
  assert.equal(centuryOf(-1), -1)
  assert.equal(centuryOf(100), 1)
  assert.equal(centuryOf(101), 2)
  assert.deepEqual(centuryYears(-1), [-100, -1])
  assert.deepEqual(centuryYears(16), [1501, 1600])
  assert.equal(centuryLabel(-1), 'Século I a.C.')
  assert.equal(centuryLabel(16), 'Século XVI')
  assert.equal(decadeLabel(1520), 'Década de 1520')
  assert.equal(millenniumOf(16), 2)
  assert.equal(millenniumOf(-3), -1)
  assert.equal(yearLabel(-1), '1 a.C.')
  assert.deepEqual(bounds(y(-1)), [0, 0])
  assert.deepEqual(bounds(y(1)), [1, 1])
})

test('faixas respeitam precisão, incerteza e intervalos; data desconhecida fica de fora', () => {
  assert.deepEqual(bounds(y(1550, 'century')), [1501, 1600])
  assert.deepEqual(bounds(y(1525, 'decade')), [1520, 1529])
  assert.deepEqual(bounds(y(325, 'year', true)), [315, 335])
  assert.deepEqual(itemSpan(item(1, 'I', y(325), y(451))), [325, 451])
  assert.equal(itemSpan(item(2, 'Sem data', null)), null)
  const rows = [item(1, 'Reforma', y(1550, 'century')), item(2, 'Sem data', null), item(3, 'c. 325', y(325, 'year', true))]
  assert.deepEqual(filterTimeline(rows).results.map(r => r.id), [3, 1])
  assert.deepEqual(filterTimeline(rows, { de: 1600, ate: 1700 }).results.map(r => r.id), [1])
  assert.deepEqual(filterTimeline(rows, { de: 330, ate: 334 }).results.map(r => r.id), [3])
  assert.deepEqual(filterTimeline(rows, { seculo: 16 }).results.map(r => r.id), [1])
})

test('ordem estável para simultâneos, filtros combinados e ordem inversa', () => {
  const rows = [item(3, 'Bravo', y(1517)), item(1, 'Alfa', y(1517)), item(2, 'Alfa', y(1517), null, { type: 'person', kind: 'person' }), item(4, 'Antes', y(-44))]
  assert.deepEqual(filterTimeline(rows).results.map(r => r.id), [4, 1, 2, 3])
  assert.deepEqual(filterTimeline(rows, { ordem: 'recentes' }).results.map(r => r.id), [3, 2, 1, 4])
  assert.deepEqual(filterTimeline(rows, { tipo: 'personagem' }).results.map(r => r.id), [2])
  assert.deepEqual(filterTimeline(rows, { tipo: 'religious', q: 'ALFA' }).results.map(r => r.id), [1])
  const groups = groupByDate(filterTimeline(rows).results)
  assert.deepEqual(groups.map(g => [g.label, g.items.length]), [['-44', 1], ['1517', 3]])
})

test('escala de navegação e vizinhos; link para a linha do tempo só com data conhecida', () => {
  const rows = [item(1, 'A', y(1517)), item(2, 'B', y(1525, 'decade')), item(3, 'C', y(354)), item(4, 'D', null, y(-50))]
  const scale = scaleOf(rows, 16)
  assert.deepEqual(scale.centuries.map(c => [c.century, c.count]), [[-1, 1], [4, 1], [16, 2]])
  assert.deepEqual(scale.decades, [{ decade: 1510, count: 1 }, { decade: 1520, count: 1 }])
  assert.deepEqual(neighbors(scale.centuries, 4), { prev: -1, next: 16 })
  assert.deepEqual(neighbors(scale.centuries, 16), { prev: 4, next: null })
  assert.equal(timelineHref('evento', 'reforma', y(1550, 'century')), '/linha-do-tempo?seculo=16&foco=evento-reforma')
  assert.equal(timelineHref('evento', 'x', null), null)
})

test('painel: “+ Adicionar” só oferece marcos com data conhecida e sem duplicidade', async () => {
  const { markerOptions, lookupState } = await import('../src/admin/timelineEntries.js')
  const person = { timeline: { available: { birth: true, death: false, life: true }, existing: ['birth'] } }
  assert.deepEqual(markerOptions(person, 'person').map(o => [o.value, o.selectable, o.reason]), [['birth', false, 'já na linha do tempo'], ['death', false, 'data desconhecida'], ['life', true, '']])
  assert.deepEqual(lookupState(person, 'person'), { disabled: false, label: 'Adicionar' })
  assert.deepEqual(lookupState({ timeline: { available: { event: true }, existing: ['event'] } }, 'event'), { disabled: true, label: 'Já adicionado' })
  assert.deepEqual(lookupState({ timeline: { available: { event: false }, existing: [] } }, 'event'), { disabled: true, label: 'Sem data conhecida' })
  const rows = [item(1, 'Agostinho', y(354), null, { type: 'person', kind: 'person', marker: 'birth' }), item(2, 'Agostinho', null, y(430), { type: 'person', kind: 'person', marker: 'death' })]
  assert.deepEqual(filterTimeline(rows, { tipo: 'falecimento' }).results.map(r => r.id), [2])
  assert.deepEqual(filterTimeline(rows, { tipo: 'personagem' }).results.map(r => r.id), [1, 2])
})
