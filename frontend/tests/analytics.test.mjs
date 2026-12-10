import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CONSENT_VERSION, articleSlug, cleanParams, collectionMode, cookieRemovals, outboundKind,
  parseConsent, publicPage, safeLocation, safeReferrer, safeTitle,
} from '../src/lib/analyticsRules.js'

const production = { enabled: true, simulate: false, protocol: 'https:', hostname: 'www.logosehistoria.com.br', webdriver: false }
const origin = 'https://www.logosehistoria.com.br'
const saved = data => JSON.stringify({ version: CONSENT_VERSION, date: new Date().toISOString(), analytics: true, ...data })

test('coleta real só no domínio oficial, ligada no build e fora de automação', () => {
  assert.equal(collectionMode(production), 'live')
  for (const change of [
    { enabled: false }, { protocol: 'http:' }, { webdriver: true }, { hostname: 'localhost' },
    { hostname: '127.0.0.1' }, { hostname: 'logosehistoria.com.br' }, { hostname: 'www.logosehistoria.com.br.exemplo.com' },
  ]) assert.equal(collectionMode({ ...production, ...change }), 'off', JSON.stringify(change))
})

test('ensaio simula; a produção nunca entra em simulação', () => {
  assert.equal(collectionMode({ ...production, enabled: false, simulate: true, protocol: 'http:', hostname: '127.0.0.1' }), 'simulation')
  assert.equal(collectionMode({ ...production, enabled: false, simulate: true }), 'off')
})

test('consentimento: aceita, recusa, expira e ignora o formato antigo', () => {
  assert.equal(parseConsent(saved({})).analytics, true)
  assert.equal(parseConsent(saved({ analytics: false })).analytics, false)
  assert.equal(parseConsent(saved({ date: '2024-01-01T00:00:00Z' })), null)
  assert.equal(parseConsent(saved({ version: 1 })), null)
  for (const raw of [null, 'all', 'essential', '{}', '[]', saved({ analytics: 'sim' }), saved({ date: 'ontem' })]) assert.equal(parseConsent(raw), null, String(raw))
})

test('só rotas públicas são medidas', () => {
  for (const path of ['/', '/artigos', '/artigos/a-nova-alianca', '/categorias', '/temas', '/bibliografia', '/personagens/agostinho', '/eventos', '/linha-do-tempo', '/glossario', '/documentos', '/pesquisa', '/contato', '/privacidade']) {
    assert.ok(publicPage(path), path)
  }
  for (const path of ['/painel-admin', '/painel-admin/artigos/1', '/minha-conta', '/conta', '/entrar', '/cadastro', '/ativar', '/ativar/abc/def', '/redefinir-senha/x/y', '/rota-desconhecida', '/constructor', '']) {
    assert.equal(publicPage(path), null, path)
  }
  assert.equal(publicPage('/artigos/a-nova-alianca').module, 'artigo')
  assert.equal(publicPage('/personagens').module, 'enciclopedia-personagens')
  assert.equal(articleSlug('/artigos/a-nova-alianca'), 'a-nova-alianca')
  assert.equal(articleSlug('/temas/patristica'), '')
})

test('endereços perdem pesquisa, âncoras, tokens e dados pessoais', () => {
  assert.equal(safeLocation(origin, '/pesquisa', '?q=minha+duvida&token=abc'), `${origin}/pesquisa`)
  assert.equal(safeLocation(origin, '/artigos', '?categoria=teologia&busca=fulano&email=a%40b.com'), `${origin}/artigos?categoria=teologia`)
  assert.equal(safeLocation(origin, '/', '?utm_source=youtube&utm_campaign=a%40b.com&utm_content=11999998888'), `${origin}/?utm_source=youtube`)
})

test('origem do tráfego e título sem dados privados', () => {
  assert.equal(safeReferrer('https://www.google.com/search?q=segredo', origin), 'https://www.google.com/')
  assert.equal(safeReferrer(`${origin}/artigos/x?q=1#c`, origin), `${origin}/artigos/x`)
  assert.equal(safeReferrer(`${origin}/minha-conta`, origin), '')
  assert.equal(safeReferrer('', origin), '')
  assert.equal(safeTitle('/pesquisa', 'Pesquisa: meu termo | Lógos & História'), 'Pesquisa no portal')
  assert.ok(!safeTitle('/contato', 'Contato de fulano@exemplo.com').includes('@'))
})

test('eventos fora da lista e campos pessoais são descartados', () => {
  assert.equal(cleanParams('sign_up', { method: 'x' }), null)
  assert.deepEqual(
    cleanParams('share', { method: 'whatsapp', content_type: 'artigo', item_id: 'slug', email: 'a@b.com', name: 'Fulano', user_id: 3 }),
    { method: 'whatsapp', content_type: 'artigo', item_id: 'slug' },
  )
  assert.deepEqual(cleanParams('article_save', { article_slug: 'a@b.com', comment: 'texto' }), {})
  for (const name of ['article_save', 'article_print', 'affiliate_click', 'video_link_click', 'video_embed_interaction', 'page_view']) {
    assert.ok(cleanParams(name, {}), name)
  }
})

test('links da Amazon e do YouTube são reconhecidos; os demais não', () => {
  assert.equal(outboundKind('https://www.amazon.com.br/dp/123?tag=x').kind, 'amazon')
  assert.equal(outboundKind('https://amzn.to/abc').kind, 'amazon')
  assert.equal(outboundKind('https://www.youtube.com/watch?v=abc&list=PL1').type, 'playlist')
  assert.equal(outboundKind('https://www.youtube.com/@logosehistoria').type, 'canal')
  assert.equal(outboundKind('https://youtu.be/abc').type, 'video')
  for (const href of ['https://wa.me/?text=x', 'https://amazon.com.exemplo.net/x', '/artigos', 'mailto:a@b.com']) assert.equal(outboundKind(href), null, href)
})

test('revogação expira somente os cookies do Analytics', () => {
  const removals = cookieRemovals('_ga=1; _ga_0DCR5PQ1VQ=2; csrftoken=3; logos_session=4; _gid=5', 'www.logosehistoria.com.br')
  assert.ok(removals.includes('_ga=; Max-Age=0; path=/; domain=.logosehistoria.com.br'))
  assert.ok(removals.includes('_ga_0DCR5PQ1VQ=; Max-Age=0; path=/'))
  assert.ok(removals.every(item => item.startsWith('_g')))
})
