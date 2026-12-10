import test from 'node:test'
import assert from 'node:assert/strict'
import { AFFILIATE_REL, bookDetails, coverAlt, initials, ratingInfo, safeAffiliateUrl } from '../src/lib/books.js'

test('link de afiliado: só http(s); esquemas perigosos são descartados', () => {
  assert.equal(safeAffiliateUrl('https://loja.test/livro?tag=x-20'), 'https://loja.test/livro?tag=x-20')
  assert.equal(safeAffiliateUrl('  http://loja.test/a  '), 'http://loja.test/a')
  assert.equal(safeAffiliateUrl('javascript:alert(1)'), '')
  assert.equal(safeAffiliateUrl('data:text/html,x'), '')
  assert.equal(safeAffiliateUrl(''), '')
  assert.equal(safeAffiliateUrl(null), '')
  assert.match(AFFILIATE_REL, /sponsored/)
  assert.match(AFFILIATE_REL, /noopener/)
})

test('avaliação: só quando cadastrada e válida; quantidade opcional', () => {
  assert.equal(ratingInfo({ rating: null, rating_count: 10 }), null)
  assert.equal(ratingInfo({}), null)
  assert.equal(ratingInfo({ rating: 7 }), null)
  const info = ratingInfo({ rating: 4.7, rating_count: 1234 })
  assert.equal(info.label, '4,7')
  assert.equal(info.stars, 4.5)
  assert.equal(info.countLabel, '1.234 avaliações')
  assert.equal(ratingInfo({ rating: 5, rating_count: 1 }).countLabel, '1 avaliação')
  assert.equal(ratingInfo({ rating: 4, rating_count: 0 }).count, null)
  assert.equal(ratingInfo({ rating: '4.2' }).label, '4,2')
})

test('textos de apoio do card', () => {
  assert.equal(coverAlt({ title: 'Confissões', author: 'Agostinho', cover: { alt: '' } }), 'Capa do livro Confissões, de Agostinho')
  assert.equal(coverAlt({ title: 'X', cover: { alt: 'Capa azul' } }), 'Capa azul')
  assert.equal(bookDetails({ publisher: 'Editora', year: 2020 }), 'Editora · 2020')
  assert.equal(bookDetails({ publisher: '', year: null }), '')
  assert.equal(initials('Teologia Sistemática'), 'TS')
  assert.equal(initials('A Cidade de Deus'), 'AC')
})
