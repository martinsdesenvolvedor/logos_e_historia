/* src/lib/recaptcha.js com um navegador falso: nenhum script é baixado. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const folders = []
test.after(() => folders.forEach(folder => rmSync(folder, { recursive: true, force: true })))

async function start(env) {
  const scripts = []
  const calls = []
  globalThis.window = { setTimeout, clearTimeout }
  globalThis.document = { createElement: () => ({ remove() { this.removed = true } }), head: { appendChild: node => scripts.push(node) } }
  globalThis.__env = env
  const folder = mkdtempSync(join(tmpdir(), 'logos-recaptcha-'))
  folders.push(folder)
  const source = readFileSync(new URL('../src/lib/recaptcha.js', import.meta.url), 'utf8').replaceAll('import.meta.env', 'globalThis.__env')
  writeFileSync(join(folder, 'recaptcha.mjs'), source)
  const module = await import(pathToFileURL(join(folder, 'recaptcha.mjs')))
  const google = () => {
    window.grecaptcha = { ready: done => done(), execute: async (key, options) => { calls.push([key, options]); return `token-${calls.length}` } }
  }
  return { module, scripts, calls, google }
}

test('desligado: não carrega script e não envia token', async () => {
  const { module, scripts } = await start({ VITE_RECAPTCHA_SITE_KEY: 'chave-publica', VITE_RECAPTCHA_ENABLED: 'false' })
  await module.loadRecaptcha()
  assert.equal(await module.recaptchaToken('contact_submit'), '')
  assert.equal(scripts.length, 0)
})

test('ligado: um único script, um token novo por envio, só com a ação', async () => {
  const { module, scripts, calls, google } = await start({ VITE_RECAPTCHA_SITE_KEY: 'chave-publica', VITE_RECAPTCHA_ENABLED: 'true' })
  assert.equal(scripts.length, 0) // importar não carrega nada
  const first = module.loadRecaptcha()
  const second = module.loadRecaptcha()
  assert.equal(scripts.length, 1)
  assert.equal(scripts[0].src, 'https://www.google.com/recaptcha/api.js?render=chave-publica')
  google()
  scripts[0].onload()
  await Promise.all([first, second])
  assert.equal(await module.recaptchaToken('contact_submit'), 'token-1')
  assert.equal(await module.recaptchaToken('contact_submit'), 'token-2')
  assert.deepEqual(calls[0], ['chave-publica', { action: 'contact_submit' }])
  assert.equal(scripts.length, 1)
})

test('falha ao carregar: erro, script removido e nova tentativa possível', async () => {
  const { module, scripts, google } = await start({ VITE_RECAPTCHA_SITE_KEY: 'chave-publica', VITE_RECAPTCHA_ENABLED: 'true' })
  const attempt = module.recaptchaToken('contact_submit')
  scripts[0].onerror()
  await assert.rejects(attempt, /recaptcha-load/)
  assert.equal(scripts[0].removed, true)
  const retry = module.recaptchaToken('contact_submit')
  assert.equal(scripts.length, 2)
  google()
  scripts[1].onload()
  assert.equal(await retry, 'token-1')
})
