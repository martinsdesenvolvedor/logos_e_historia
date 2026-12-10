import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contrastLevel, contrastRatio, previewCreative, safeDestination, CTA_DEFAULTS, EFFECT_DEFAULTS } from '../src/lib/adCta.js'

test('contraste WCAG: mesmos valores do servidor', () => {
  assert.equal(contrastRatio('#000000', '#ffffff'), 21)
  assert.equal(contrastRatio('#ffffff', '#ffffff'), 1)
  assert.equal(contrastRatio('#abc', '#ffffff'), null)
  assert.equal(contrastLevel('#243b6b', '#ffffff'), 'ok')
  assert.equal(contrastLevel('#2e86c1', '#ffffff'), 'warn') // entre 3:1 e 4,5:1: aviso
  assert.equal(contrastLevel('#aaaaaa', '#bbbbbb'), 'blocked')
  assert.equal(contrastLevel('red', '#fff'), null)
})

test('destino do botão: só http, https e caminhos internos', () => {
  for (const ok of ['', 'https://loja.example/x?a=1', 'http://loja.example', '/artigos/exemplo']) assert.equal(safeDestination(ok), true, ok)
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.example', 'ftp://x.example', 'https://u:p@x.example', '/api/ads/click/x', '/painel-admin/x', 'https://a b', 'vbscript:x']) assert.equal(safeDestination(bad), false, bad)
})

test('botão e efeitos vêm desligados por padrão', () => {
  assert.equal(CTA_DEFAULTS.cta_enabled, false)
  assert.equal(EFFECT_DEFAULTS.effect, 'none')
  assert.equal(EFFECT_DEFAULTS.effect_repeats <= 3, true)
})

test('prévia: botão independente por peça e links neutralizados', () => {
  const image = { url: '/m/a.webp', width: 300, height: 250 }
  const plain = previewCreative({ ...CTA_DEFAULTS, ...EFFECT_DEFAULTS, target_url: 'https://loja.example' }, image)
  assert.equal(plain.cta, null)
  assert.equal(plain.effect, null)
  const withCta = previewCreative({ ...CTA_DEFAULTS, ...EFFECT_DEFAULTS, cta_enabled: true, cta_text: 'Comprar agora', cta_position: 'overlay-bottom', effect: 'shine', target_url: '/artigos/x' }, image)
  assert.equal(withCta.cta.text, 'Comprar agora')
  assert.equal(withCta.cta.href, '#') // a prévia nunca navega nem contabiliza
  assert.equal(withCta.effect.name, 'shine')
  assert.equal(previewCreative({}, null), null)
})
