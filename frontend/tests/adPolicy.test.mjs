import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adAllowed, deviceFor, inArticleLimit, layoutGrid, planInArticle, planPage, planRails } from '../src/lib/adPolicy.js'

const ad = (key, extra = {}) => ({ key, priority: 50, show_desktop: true, show_tablet: true, show_mobile: true, min_viewport: 0, min_content: 0, format: '970x90', ...extra })

test('dispositivos seguem os pontos de quebra das grades', () => {
  assert.equal(deviceFor(1440), 'desktop'); assert.equal(deviceFor(1100), 'tablet'); assert.equal(deviceFor(600), 'mobile')
})

test('dispositivo, largura mínima e conteúdo mínimo', () => {
  assert.equal(adAllowed(ad('a', { show_mobile: false }), { width: 390 }), false)
  assert.equal(adAllowed(ad('a', { min_viewport: 1200 }), { width: 1100 }), false)
  assert.equal(adAllowed(ad('a', { min_content: 6 }), { width: 1440, content: 5 }), false)
  assert.equal(adAllowed(ad('a', { min_content: 6 }), { width: 1440, content: 6 }), true)
})

test('prioridade e limite por página; laterais e internas fora da contagem', () => {
  const ads = ['a', 'b', 'c', 'd'].map((k, i) => ad(k, { priority: 10 + i }))
  ads.push(ad('global-left', { format: '160x600' }), ad('article-02', { format: 'in-article', priority: 99 }))
  assert.deepEqual(Object.keys(planPage(ads, { width: 390 })).sort(), ['b', 'c', 'd']) // celular: 3
  assert.deepEqual(Object.keys(planPage(ads, { width: 1440 })).sort(), ['a', 'b', 'c', 'd'])
})

test('grade equilibrada: 12 itens preservados, sem fileira isolada criada por anúncio', () => {
  const cell = ad('cell', { priority: 60 }), row = ad('row'), late = ad('late', { priority: 40 })
  const keys = out => Object.entries(out).flatMap(([i, list]) => list.map(s => [Number(i), s.ad.key]))
  const slots = [{ ad: cell, after: 3, kind: 'cell' }, { ad: row, after: 6, kind: 'row' }, { ad: late, after: 9, kind: 'cell' }]
  assert.deepEqual(keys(layoutGrid(12, slots, 3)), [[5, 'row']]) // 12 + 2 células deixariam 2 itens sozinhos: células descartadas
  assert.deepEqual(keys(layoutGrid(11, slots, 3)), [[2, 'cell'], [7, 'row']]) // 11 + 1 célula = 4 fileiras completas
  assert.deepEqual(keys(layoutGrid(12, slots, 2)), [[2, 'cell'], [6, 'row'], [8, 'late']]) // 2 colunas: 12 + 2 = 7 fileiras completas
  assert.deepEqual(layoutGrid(3, [{ ad: cell, after: 3, kind: 'cell' }], 3), {}) // não abre fileira nova no fim
  assert.deepEqual(keys(layoutGrid(5, [{ ad: cell, after: 5, kind: 'cell' }], 3)), [[4, 'cell']]) // ocupa espaço livre natural
  assert.deepEqual(layoutGrid(5, [{ ad: row, after: 4, kind: 'row' }], 3), {}) // faixa nunca fecha a grade
})

test('densidade por página e por quantidade de conteúdo', () => {
  const ads = ['a', 'b', 'c', 'd', 'e'].map((k, i) => ad(k, { priority: 10 + i }))
  assert.equal(Object.keys(planPage(ads, { width: 1440, page: 'categories' })).length, 3)
  assert.equal(Object.keys(planPage(ads, { width: 1440, page: 'saved', units: 2 })).length, 0) // 1–2 itens: sem publicidade
  assert.equal(Object.keys(planPage(ads, { width: 1440, page: 'saved', units: 5 })).length, 1)
  assert.equal(Object.keys(planPage(ads, { width: 1440, page: 'saved', units: 5, preview: true })).length, 5)
  assert.ok(!('home-rail-x-left' in planPage([ad('home-rail-x-left')], { width: 1440, page: 'home' })))
})

test('laterais por região: cabem na região, na margem e respeitam o limite', () => {
  const rail = (key, h = 600, w = 160, extra = {}) => ad(key, { format: '160x600', width: w, min_height_desktop: h, show_tablet: false, show_mobile: false, ...extra })
  const ads = [rail('global-left'), rail('global-right'), rail('p-rail-mid-left', 240, 120), rail('p-rail-mid-right', 240, 120, { min_content: 7 })]
  const regions = [{ top: 0, left: 'global-left', right: 'global-right' }, { top: 700, left: 'p-rail-mid-left', right: 'p-rail-mid-right' }]
  const got = opts => planRails(regions, ads, { width: 1920, margin: 380, limit: 1100, page: 'themes', content: 12, ...opts }).map(r => `${r.ad.key}@${r.top}`)
  assert.deepEqual(got(), ['global-left@0', 'p-rail-mid-right@700']) // alternância: uma margem por região
  assert.deepEqual(got({ content: 6 }), ['global-left@0', 'p-rail-mid-left@700']) // direita inelegível: usa a esquerda
  assert.deepEqual(got({ limit: 900 }), ['global-left@0']) // 240 px não cabem em 200 px
  assert.deepEqual(got({ margin: 150 }), []) // margem insuficiente
  assert.deepEqual(got({ width: 1000 }), []) // tablet: sem laterais
  const single = planRails([regions[0]], ads, { width: 1920, margin: 380, limit: 1100, page: 'categories', content: 12 }).map(r => r.ad.key)
  assert.deepEqual(single, ['global-left', 'global-right']) // região única: as duas margens
  const many = [0, 700, 1400, 2100].map((top, i) => ({ top, left: `r${i}-left`, right: `r${i}-right` }))
  const railAds = many.flatMap((r, i) => [rail(`r${i}-left`, 240, 120), rail(`r${i}-right`, 240, 120)])
  assert.equal(planRails(many, railAds, { width: 1920, margin: 380, limit: 2800, page: 'home', content: 12 }).length, 3) // limite da Home
})

const para = (words, extra = {}) => ({ tag: 'P', words, plain: true, ...extra })
const keys = ['article-02', 'article-03', 'article-04', 'article-07', 'article-08', 'article-09', 'article-10', 'article-11', 'article-12']
const inArt = keys.map(k => ad(k, { format: 'in-article', min_content: 0 }))
const row = (first, gap, max, enabled = true) => ({ enabled, first, gap, max })
const settings = { inarticle: { desktop: row(400, 400, 9), tablet: row(400, 400, 8), mobile: row(400, 400, 6) } }
const long = n => { const blocks = []; for (let i = 0; i < n; i++) blocks.push(i % 5 === 0 ? { tag: 'H2', words: 5, plain: false } : i % 7 === 0 ? { tag: 'BLOCKQUOTE', words: 40, plain: false } : para(100)); return blocks }
const total = blocks => blocks.reduce((s, b) => s + b.words, 0)

test('limite teórico segue a configuração (tabela de referência) e é independente por dispositivo', () => {
  const table = { 399: [0, 0, 0], 400: [1, 1, 1], 800: [2, 2, 2], 1390: [3, 3, 3], 2400: [6, 6, 6], 2800: [7, 7, 6], 3200: [8, 8, 6], 3600: [9, 8, 6], 9000: [9, 8, 6] }
  for (const [words, want] of Object.entries(table)) assert.deepEqual(['desktop', 'tablet', 'mobile'].map(d => inArticleLimit(Number(words), settings.inarticle[d])), want, words)
  assert.equal(inArticleLimit(5000, row(400, 400, 9, false)), 0)
  assert.equal(inArticleLimit(5000, undefined), 0)
})

test('sem configuração carregada ou artigo curto não há anúncio interno', () => {
  assert.deepEqual(planInArticle(Array.from({ length: 6 }, () => para(50)), inArt, { width: 1440, settings }), [])
  assert.deepEqual(planInArticle(long(40), inArt, { width: 1440 }), [])
})

test('distribuição: entre blocos completos, espaçada, sem forçar o limite', () => {
  const blocks = long(60)
  const plan = planInArticle(blocks, inArt, { width: 1440, settings })
  assert.ok(plan.length >= 5 && plan.length <= inArticleLimit(total(blocks), settings.inarticle.desktop))
  for (const { after } of plan) { assert.equal(blocks[after].tag, 'P'); assert.ok(blocks[after + 1]); assert.ok(blocks[after].plain) }
  const acc = plan.map(p => blocks.slice(0, p.after + 1).reduce((s, b) => s + b.words, 0))
  for (let i = 1; i < acc.length; i++) assert.ok(acc[i] - acc[i - 1] >= 300)
  assert.equal(new Set(plan.map(p => p.after)).size, plan.length) // nunca dois no mesmo ponto
  assert.ok(plan.every((p, i) => i === 0 || p.after - plan[i - 1].after > 1)) // nunca consecutivos
  assert.ok(planInArticle(blocks, inArt, { width: 390, settings }).length <= 6)
  assert.ok(planInArticle(blocks, inArt, { width: 800, settings }).length <= 8)
})

test('artigo de 1.390 palavras comporta até três anúncios nos três dispositivos', () => {
  const blocks = Array.from({ length: 14 }, () => para(99)) // 1.386 palavras em parágrafos completos
  for (const width of [1440, 800, 390]) assert.equal(planInArticle(blocks, inArt, { width, settings }).length, 3, String(width))
})

test('desativar um dispositivo não afeta os demais; referências finais não contam', () => {
  const off = { inarticle: { ...settings.inarticle, tablet: row(400, 400, 8, false) } }
  const blocks = Array.from({ length: 14 }, () => para(99))
  assert.equal(planInArticle(blocks, inArt, { width: 800, settings: off }).length, 0)
  assert.equal(planInArticle(blocks, inArt, { width: 1440, settings: off }).length, 3)
  const withRefs = [...blocks.slice(0, 3), { tag: 'DIV', words: 0, plain: false }] // 297 palavras úteis + referências
  assert.equal(planInArticle(withRefs, inArt, { width: 1440, settings }).length, 0)
})

test('posições inativas ou não autorizadas no dispositivo reduzem a quantidade (sem espaços vazios)', () => {
  const blocks = long(60)
  const noMobile = inArt.map(a => (a.key === 'article-04' ? { ...a, show_mobile: false } : a))
  const base = planInArticle(blocks, inArt, { width: 390, settings }).length
  assert.ok(planInArticle(blocks, noMobile, { width: 390, settings }).length <= base)
  assert.deepEqual(planInArticle(blocks, [inArt[0]], { width: 1440, settings }).map(p => p.ad.key), ['article-02'])
})
