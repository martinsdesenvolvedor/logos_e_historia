import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allocateBudget, fitCount, individualBudget, nominalWidth } from '../src/lib/adLayout.js'

test('fitCount: nunca comprime peças para cumprir a composição', () => {
  assert.equal(fitCount([300, 300, 300], 1000), 3) // 300×3 + 2×16 = 932
  assert.equal(fitCount([300, 300, 300], 700), 2) // 616 cabe; três não
  assert.equal(fitCount([300, 300, 300], 931), 2)
  assert.equal(fitCount([300, 300, 300], 932), 3)
  assert.equal(fitCount([300, 300, 300], 320), 1)
  assert.equal(fitCount([300, 300, 300], 200), 1) // ao menos uma, mesmo que maior que o contêiner (a peça é reduzida pela largura disponível)
  assert.equal(fitCount([], 800), 0)
  assert.equal(fitCount([320], 390), 1)
  assert.equal(fitCount([150, 150], 390), 2) // celular com peças pequenas
  assert.equal(fitCount([970, 970], 1200), 1)
})

test('allocateBudget: blocos não multiplicam o limite configurado', () => {
  assert.deepEqual(allocateBudget([1, 3, 2, 1], 9), [1, 3, 2, 1]) // 7 peças em 4 blocos: dentro do orçamento
  assert.deepEqual(allocateBudget([3, 3, 3], 6), [3, 2, 1]) // 1 por bloco primeiro; extras na ordem
  assert.deepEqual(allocateBudget([3, 3, 3], 3), [1, 1, 1])
  assert.deepEqual(allocateBudget([3, 3, 3], 2), [1, 1, 0]) // blocos além do orçamento são omitidos
  assert.deepEqual(allocateBudget([2, 0, 2], 3), [2, 0, 1])
  assert.deepEqual(allocateBudget([1, 2], 0), [0, 0])
  const total = allocateBudget([3, 3, 3, 3, 3, 3, 3, 3, 3], 9).reduce((a, b) => a + b, 0)
  assert.equal(total, 9) // nove blocos triplos com limite 9 = no máximo 9 anúncios individuais
})

test('orçamento individual padrão é o máximo de blocos configurado', () => {
  assert.equal(individualBudget({ enabled: true, max: 9 }), 9)
  assert.equal(individualBudget({ enabled: true, max: 9, max_ads: 14 }), 14)
  assert.equal(individualBudget({ enabled: false, max: 9 }), 0)
  assert.equal(individualBudget(undefined), 0)
})

test('largura nominal usa a imagem do dispositivo', () => {
  const creative = { sources: { desktop: { width: 300 }, tablet: { width: 300 }, mobile: { width: 160 } } }
  assert.equal(nominalWidth(creative, 'mobile'), 160)
  assert.equal(nominalWidth(creative, 'desktop'), 300)
  assert.equal(nominalWidth(null, 'desktop'), 0)
})

test('allocateInArticle: blocos 1 + 3 + 2 + 1 respeitam o orçamento e a largura do corpo do texto', async () => {
  const { allocateInArticle } = await import('../src/lib/adLayout.js')
  const piece = width => ({ sources: { desktop: { width }, tablet: { width }, mobile: { width } } })
  const ad = n => ({ creatives: Array.from({ length: n }, () => piece(300)) })
  const plan = [{ ad: ad(1), after: 2 }, { ad: ad(3), after: 6 }, { ad: ad(2), after: 9 }, { ad: ad(1), after: 14 }]
  const row = { enabled: true, max: 9 }
  const wide = allocateInArticle(plan, { device: 'desktop', container: 1000, row })
  assert.deepEqual(wide.map(item => item.count), [1, 3, 2, 1]) // 4 interrupções, 7 anúncios individuais, dentro de 9
  const narrow = allocateInArticle(plan, { device: 'desktop', container: 700, row }) // corpo estreito: no máximo 2 lado a lado
  assert.deepEqual(narrow.map(item => item.count), [1, 2, 2, 1])
  const tight = allocateInArticle(plan, { device: 'desktop', container: 1000, row: { enabled: true, max: 3 } })
  assert.deepEqual(tight.map(item => item.count), [1, 1, 1]) // orçamento 3: uma peça por bloco; o 4º bloco não entra
  const placeholders = allocateInArticle([{ ad: {}, after: 1 }, { ad: {}, after: 5 }], { device: 'mobile', container: 360, row })
  assert.deepEqual(placeholders.map(item => item.count), [1, 1])
  assert.equal(allocateInArticle(plan, { device: 'desktop', container: 1000, row: { enabled: false, max: 9 } }).length, 0)
})
