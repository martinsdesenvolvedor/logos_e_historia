import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FORMATS, dimensionsByDevice, formatName, locationBucket, minContentUnit, needsAdvertiser, placementKind, presetForFormat, standardSize } from '../src/lib/adFormats.js'

test('trocar 970 × 90 por 300 × 250 atualiza largura, alturas e referências (caso da homologação)', () => {
  const preset = presetForFormat('300x250', { current: { min_height_mobile: 100 } })
  assert.deepEqual(preset, { width: 300, min_height_desktop: 250, min_height_tablet: 250, min_height_mobile: 250, desktop_size: '300 × 250', mobile_size: '300 × 250' })
})

test('faixas largas se adaptam: largura fluida e altura do celular proporcional', () => {
  assert.deepEqual(presetForFormat('970x90'), { width: null, min_height_desktop: 90, min_height_tablet: 90, min_height_mobile: 100, desktop_size: '970 × 90', mobile_size: 'Adaptável' })
  const billboard = presetForFormat('970x250')
  assert.equal(billboard.min_height_mobile, 250)
  assert.equal(billboard.width, null)
  assert.equal(presetForFormat('728x90').min_height_mobile, 100)
})

test('laterais: largura do formato e sem altura de tablet', () => {
  const rail = presetForFormat('160x600', { rail: true, current: { min_height_mobile: 600 } })
  assert.equal(rail.width, 160)
  assert.equal(rail.min_height_desktop, 600)
  assert.equal(rail.min_height_tablet, null)
})

test('formatos livres não alteram as alturas configuradas', () => {
  assert.deepEqual(presetForFormat('custom'), { desktop_size: 'Personalizado', mobile_size: 'Adaptável' })
  const responsive = presetForFormat('responsive')
  assert.equal(responsive.width, null)
  assert.equal('min_height_desktop' in responsive, false)
  assert.equal(presetForFormat('in-article', { current: { min_height_desktop: 320 } }).min_height_desktop, 320)
})

test('todos os formatos têm descrição em português e preservam os identificadores', () => {
  assert.equal(FORMATS.length, 14)
  assert.ok(FORMATS.every(([id, name, text]) => id && name && text))
  assert.equal(formatName('970x250'), '970 × 250')
  assert.match(FORMATS.find(([id]) => id === '970x250')[2], /Billboard — banner de grande destaque/)
  assert.match(FORMATS.find(([id]) => id === '728x90')[2], /Leaderboard — faixa horizontal/)
  assert.match(FORMATS.find(([id]) => id === 'in-feed')[2], /entre cards/)
  assert.match(FORMATS.find(([id]) => id === 'in-article')[2], /corpo do artigo/)
  assert.match(FORMATS.find(([id]) => id === 'responsive')[2], /espaço disponível/)
  assert.deepEqual(standardSize('300x250'), { w: 300, h: 250 })
  assert.equal(standardSize('responsive'), null)
})

test('prévia de dimensões distingue nominal e reservada', () => {
  const dims = dimensionsByDevice({ format: '970x90', width: null, min_height_desktop: 90, min_height_tablet: 90, min_height_mobile: 100, show_desktop: true, show_tablet: true, show_mobile: false })
  assert.deepEqual(dims.desktop.nominal, { w: 970, h: 90 })
  assert.equal(dims.mobile.shown, false)
  assert.equal(dims.mobile.reserved.h, 100)
  assert.equal(dims.mobile.adaptive, true)
  const rect = dimensionsByDevice({ format: '300x250', width: 300, min_height_desktop: 250, min_height_tablet: 250, min_height_mobile: 250 })
  assert.equal(rect.mobile.adaptive, false)
  assert.equal(rect.desktop.reserved.w, 300)
})

test('localização e tipo de ponto vêm dos metadados reais', () => {
  assert.equal(placementKind({ key: 'article-02', format: 'in-article', section: 'Corpo do artigo' }), 'between-paragraphs')
  assert.equal(placementKind({ key: 'home-rail-topics-left', format: '160x600', section: 'Rotas de conhecimento' }), 'sidebar')
  assert.equal(placementKind({ key: 'library-04', format: 'in-feed', section: 'Grade' }), 'between-cards')
  assert.equal(placementKind({ key: 'article-01', format: '970x90', section: 'Topo' }), 'top')
  assert.equal(placementKind({ key: 'article-06', format: '970x90', section: 'Fechamento' }), 'bottom')
  assert.equal(locationBucket({ key: 'article-06', format: '970x90', section: 'Fechamento' }), 'inferior')
  assert.equal(locationBucket({ key: 'themes-rail-mid-left', format: '120x240', section: 'Parte intermediária' }), 'lateral')
  assert.equal(locationBucket({ key: 'article-02', format: 'in-article', section: 'Corpo do artigo' }), 'intermediaria')
})

test('conteúdo mínimo: palavras nas posições de leitura, itens nas listagens', () => {
  assert.equal(minContentUnit({ key: 'article-03', format: 'in-article', section: 'Corpo do artigo' }).unit, 'palavras')
  assert.equal(minContentUnit({ key: 'library-04', format: 'in-feed', section: 'Grade' }).unit, 'itens')
  assert.equal(minContentUnit({ key: 'home-05', format: '728x90', section: 'Rotas de conhecimento' }).unit, 'itens')
})

test('tipos de campanha que exigem anunciante', () => {
  assert.equal(needsAdvertiser('external'), true)
  assert.equal(needsAdvertiser('own'), false)
  assert.equal(needsAdvertiser('institutional'), false)
})
