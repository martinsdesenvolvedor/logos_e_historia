/* Fluxo completo de src/lib/analytics.js com um navegador falso: nenhum script é baixado e nada sai da máquina. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const folders = []
test.after(() => folders.forEach(folder => rmSync(folder, { recursive: true, force: true })))

async function start({ origin, env, path = '/' }) {
  const browser = { scripts: [], cookieWrites: [], reloads: 0, flagsAtNavigation: [], store: new Map() }
  const window = new EventTarget()
  const url = new URL(path, origin)
  window.location = { origin: url.origin, protocol: url.protocol, hostname: url.hostname, pathname: url.pathname, search: url.search, href: url.href, reload: () => { browser.reloads += 1 } }
  window.navigator = { webdriver: false }
  const navigate = (state, unused, to) => {
    browser.flagsAtNavigation.push(window['ga-disable-G-TESTE'])
    const next = new URL(to, window.location.href)
    Object.assign(window.location, { pathname: next.pathname, search: next.search, href: next.href })
  }
  window.history = { pushState: navigate, replaceState: navigate }
  const document = {
    title: 'Início', referrer: 'https://www.google.com/search?q=segredo', head: { appendChild: node => browser.scripts.push(node) }, createElement: () => ({}),
    get cookie() { return '_ga=1; _ga_TESTE=2; logos_session=3' },
    set cookie(value) { browser.cookieWrites.push(value) },
  }
  const localStorage = { getItem: key => browser.store.get(key) ?? null, setItem: (key, value) => browser.store.set(key, value) }
  Object.assign(globalThis, { window, document, localStorage, __env: env })
  console.info = () => {}

  const folder = mkdtempSync(join(tmpdir(), 'logos-analytics-'))
  folders.push(folder)
  for (const name of ['analyticsRules', 'consent', 'analytics']) {
    const source = readFileSync(new URL(`../src/lib/${name}.js`, import.meta.url), 'utf8')
      .replaceAll('import.meta.env', 'globalThis.__env')
      .replace(/from '\.\/(analyticsRules|consent)'/g, "from './$1.mjs'")
    writeFileSync(join(folder, `${name}.mjs`), source)
  }
  const analytics = await import(pathToFileURL(join(folder, 'analytics.mjs')))
  const consent = await import(pathToFileURL(join(folder, 'consent.mjs')))
  const events = name => (window.dataLayer || []).filter(entry => entry[0] === 'event' && entry[1] === name).map(entry => entry[2])
  return { browser, window, document, analytics, consent, events }
}

const env = { VITE_GA_MEASUREMENT_ID: 'G-TESTE', VITE_GOOGLE_TAG_ID: 'GTM-TESTE' }

test('produção: nada antes do consentimento, uma visita por navegação, áreas privadas e revogação', async () => {
  const { browser, window, document, analytics, consent, events } = await start({ origin: 'https://www.logosehistoria.com.br', env: { ...env, VITE_ANALYTICS_ENABLED: 'true' } })
  assert.equal(analytics.analyticsMode, 'live')

  // sem escolha e depois com recusa: nenhum script, nenhum dado
  analytics.pageView()
  consent.saveConsent(false)
  analytics.pageView()
  assert.equal(analytics.track('article_save', { article_slug: 'x' }), false)
  assert.equal(browser.scripts.length, 0)
  assert.equal(window.dataLayer, undefined)
  assert.equal(window['ga-disable-G-TESTE'], true)

  // aceite: uma única tag, consentimento declarado antes da configuração, sem anúncios
  consent.saveConsent(true)
  analytics.pageView()
  analytics.pageView() // filtro, âncora ou remontagem no mesmo caminho
  assert.deepEqual(browser.scripts.map(script => script.src), ['https://www.googletagmanager.com/gtm.js?id=GTM-TESTE'])
  assert.equal(events('page_view').length, 1)
  assert.equal(events('page_view')[0].page_referrer, 'https://www.google.com/')
  const commands = window.dataLayer.map(entry => `${entry[0]}:${entry[1]}`)
  assert.ok(commands.indexOf('consent:default') < commands.indexOf('config:G-TESTE'))
  const config = window.dataLayer.find(entry => entry[0] === 'config')[2]
  assert.equal(config.send_page_view, false)
  assert.equal(config.allow_google_signals, false)
  assert.equal(config.allow_ad_personalization_signals, false)

  document.title = 'Pesquisa: meu segredo | Lógos & História'
  window.history.pushState({}, '', '/pesquisa?q=meu+segredo')
  analytics.pageView()
  assert.equal(events('page_view').length, 2)
  assert.ok(!JSON.stringify(window.dataLayer).includes('segredo'))

  // público → privado: o envio é desligado antes de o endereço mudar
  window.history.pushState({}, '', '/minha-conta/artigos-salvos')
  assert.equal(browser.flagsAtNavigation.at(-1), true)
  assert.equal(window['ga-disable-G-TESTE'], true)
  const before = window.dataLayer.length
  analytics.leftPage()
  analytics.pageView()
  assert.equal(analytics.track('share', { method: 'whatsapp' }), false)
  assert.equal(window.dataLayer.length, before)

  window.history.pushState({}, '', '/artigos/a-nova-alianca')
  assert.equal(window['ga-disable-G-TESTE'], false)

  // revogação
  consent.saveConsent(false)
  assert.equal(window['ga-disable-G-TESTE'], true)
  assert.ok(browser.cookieWrites.some(item => item.startsWith('_ga=;')))
  assert.ok(browser.cookieWrites.every(item => item.startsWith('_ga')))
  assert.equal(browser.reloads, 1)
  analytics.pageView()
  assert.equal(analytics.track('article_save', { article_slug: 'x' }), false)
  assert.equal(events('page_view').length, 2)
  assert.equal(consent.getConsent().analytics, false) // a recusa persiste
})

test('ensaio: eventos apenas simulados, sem script, sem dataLayer e sem tocar em cookies', async () => {
  const { browser, window, analytics, consent } = await start({ origin: 'http://127.0.0.1:8089', env: { ...env, VITE_ANALYTICS_ENABLED: 'false', VITE_ANALYTICS_SIMULATE: 'true' } })
  assert.equal(analytics.analyticsMode, 'simulation')
  analytics.pageView()
  assert.equal(window.__logosAnalytics, undefined)
  consent.saveConsent(true)
  analytics.pageView()
  analytics.pageView()
  assert.deepEqual(window.__logosAnalytics.map(item => item.event), ['page_view'])
  consent.saveConsent(false)
  assert.equal(analytics.track('article_save', { article_slug: 'x' }), false)
  assert.equal(browser.scripts.length, 0)
  assert.equal(window.dataLayer, undefined)
  assert.equal(browser.cookieWrites.length, 0)
})
