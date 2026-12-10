import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { authorSurname, citationLabel, clampImageWidth, columnWidths, initialImageWidth, pageText } from '../src/lib/editorialRules.js'
import { enhanceRichHtml } from '../src/lib/richHtml.js'

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')

test('imagem: largura inicial depende da orientação e não amplia imagem pequena', () => {
  assert.equal(initialImageWidth(1600, 900), 75)
  assert.equal(initialImageWidth(800, 1400), 40)
  assert.equal(initialImageWidth(900, 900), 55)
  assert.equal(initialImageWidth(200, 120), 30)
  assert.equal(clampImageWidth(3), 20)
  assert.equal(clampImageWidth(63), 65)
  assert.equal(clampImageWidth(400), 100)
})

test('tabela: larguras por coluna respeitam células mescladas', () => {
  assert.deepEqual(columnWidths([{ colspan: '2', colwidth: '200,0' }, {}, { colwidth: '90' }]), [200, 0, 0, 90])
})

test('citação autor-data conforme a NBR 10520:2023', () => {
  const one = { authors: 'AGOSTINHO, Santo', title: 'Confissões', year: '2017' }
  assert.equal(citationLabel(one, { page: '45', pageEnd: '46' }), '(Agostinho, 2017, p. 45-46)')
  assert.equal(citationLabel(one, { mode: 'narrative', page: '19' }), 'Agostinho (2017, p. 19)')
  const two = { authors: 'SILVA, Ana; SOUZA, Bruno', year: '2020' }
  assert.equal(citationLabel(two), '(Silva; Souza, 2020)')
  assert.equal(citationLabel(two, { mode: 'narrative' }), 'Silva e Souza (2020)')
  assert.equal(citationLabel({ authors: 'A, a; B, b; C, c; D, d', year: '1999' }), '(A et al., 1999)')
  assert.equal(authorSurname('IBGE'), 'IBGE')
  assert.equal(authorSurname('SOUZA DE ALMEIDA, João'), 'Souza de Almeida')
})

test('dados ausentes não são inventados', () => {
  assert.equal(citationLabel({ authors: '', title: 'O documento antigo', year: '' }), '(O documento…)')
  assert.equal(citationLabel({ authors: 'LUTERO, Martinho', year: '' }, { mode: 'narrative' }), 'Lutero')
  assert.equal(pageText('', '9'), '')
})

test('capitular só no primeiro parágrafo direto do texto', () => {
  assert.ok(css.includes('.prose>p:first-of-type::first-letter{float:left'))
  assert.ok(!/\.prose p:first-child:first-letter/.test(css))
})

test('sem DOM o conteúdo passa sem alteração', () => {
  assert.deepEqual(enhanceRichHtml('<table></table>'), { html: '<table></table>', notes: [] })
})

test('crédito da imagem ganha "Fonte:" sem duplicar nem aparecer vazio', async () => {
  const { creditLine, isLongCaption } = await import('../src/lib/editorialRules.js')
  assert.equal(creditLine('Imagem ilustrativa de teste.'), 'Fonte: Imagem ilustrativa de teste.')
  assert.equal(creditLine('Fonte: Museu Britânico'), 'Fonte: Museu Britânico')
  assert.equal(creditLine('  fonte:Museu '), 'fonte:Museu')
  assert.equal(creditLine('Fontes: A; B'), 'Fontes: A; B')
  assert.equal(creditLine('   '), '')
  assert.equal(creditLine(undefined), '')
  assert.equal(isLongCaption('A beleza da criação.'), false)
  assert.equal(isLongCaption('x'.repeat(111)), true)
})
