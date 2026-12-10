import assert from 'node:assert/strict'
import test from 'node:test'
import { compareTerms, filterGlossary, initialOf, letterCounts } from '../src/lib/glossary.js'

const t = (id, term, extra = {}) => ({ id, term, summary: `Definição de ${term}.`, names: [], area_slugs: [], ...extra })
const rows = [t(1, 'Êxodo'), t(2, 'Ética', { area_slugs: ['filosofia'] }), t(3, 'Ágape', { names: ['Caridade', 'Amor fraterno'] }), t(4, 'Agostinianismo', { featured: true }), t(5, 'Exegese'), t(6, '1 Clemente')]

test('A–Z em português: letras acentuadas na letra base; ordem alfabética sem deslocar acentuados', () => {
  assert.equal(initialOf('Ágape'), 'A')
  assert.equal(initialOf('Êxodo'), 'E')
  assert.equal(initialOf('Ética'), 'E')
  assert.equal(initialOf('1 Clemente'), '#')
  assert.deepEqual([...rows].sort(compareTerms).map(r => r.term), ['1 Clemente', 'Ágape', 'Agostinianismo', 'Ética', 'Exegese', 'Êxodo'])
  assert.deepEqual(filterGlossary(rows, { letra: 'e' }).results.map(r => r.term), ['Ética', 'Exegese', 'Êxodo'])
})

test('pesquisa sem acentos por termo, sinônimo e definição; filtros e contagem por letra', () => {
  assert.deepEqual(filterGlossary(rows, { q: 'caridade' }).results.map(r => r.id), [3])
  assert.deepEqual(filterGlossary(rows, { q: 'EXODO' }).results.map(r => r.id), [1])
  assert.deepEqual(filterGlossary(rows, { q: 'definicao de etica' }).results.map(r => r.id), [2])
  assert.deepEqual(filterGlossary(rows, { area: 'filosofia' }).results.map(r => r.id), [2])
  assert.deepEqual(filterGlossary(rows, { destaque: '1' }).results.map(r => r.id), [4])
  const counts = Object.fromEntries(letterCounts(rows).map(x => [x.letter, x.count]))
  assert.deepEqual([counts.A, counts.E, counts.B, counts['#']], [2, 3, 0, 1])
  assert.equal(letterCounts(rows, { q: 'agape', letra: 'E' }).find(x => x.letter === 'A').count, 1) // a letra não restringe a própria contagem
})
