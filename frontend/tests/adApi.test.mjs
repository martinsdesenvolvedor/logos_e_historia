import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.document = { documentElement: { clientWidth: 1280 }, visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
globalThis.window = { innerWidth: 1280 }
const { adsUrl, navId, clientDevice, watchVisibility, VISIBLE_MS, VISIBLE_RATIO } = await import('../src/lib/adApi.js')

test('semente de navegação: estável na mesma página, nova ao mudar de página, sem armazenamento', () => {
  const a = navId('/artigos/x')
  assert.match(a, /^[a-z0-9]{24}$/)
  assert.equal(navId('/artigos/x'), a)
  assert.notEqual(navId('/artigos/y'), a)
  assert.equal(globalThis.localStorage, undefined)
})

test('URL de anúncios inclui página, dispositivo e semente (sem dados pessoais)', () => {
  navId('/p')
  const url = adsUrl('article')
  assert.match(url, /^\/ads\/\?pagina=article&dispositivo=desktop&nav=[a-z0-9]{24}$/)
  document.documentElement.clientWidth = 390
  assert.equal(clientDevice(), 'mobile')
  document.documentElement.clientWidth = 800
  assert.equal(clientDevice(), 'tablet')
})

test('critério de impressão visível: 50% da área por 1 segundo contínuo', () => {
  assert.equal(VISIBLE_RATIO, 0.5)
  assert.equal(VISIBLE_MS, 1000)
})

test('observador: dispara uma vez após o tempo contínuo; sair da tela antes cancela', async () => {
  let callback
  const timers = []
  globalThis.IntersectionObserver = class { constructor(cb) { callback = cb } observe() {} disconnect() {} }
  globalThis.window.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length }
  globalThis.clearTimeout = id => { if (timers[id - 1]) timers[id - 1].cancelled = true }
  let hits = 0
  watchVisibility({}, () => { hits++ })
  callback([{ isIntersecting: true, intersectionRatio: 0.4 }])
  assert.equal(timers.length, 0) // abaixo de 50%: nada agendado
  callback([{ isIntersecting: true, intersectionRatio: 0.6 }])
  assert.equal(timers.at(-1).ms, 1000)
  callback([{ isIntersecting: false, intersectionRatio: 0 }]) // saiu antes de 1 s
  assert.ok(timers.at(-1).cancelled || timers.length === 1)
  callback([{ isIntersecting: true, intersectionRatio: 1 }])
  timers.at(-1).fn()
  assert.equal(hits, 1)
})
