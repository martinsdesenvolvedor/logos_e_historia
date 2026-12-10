import test from 'node:test'
import assert from 'node:assert/strict'
import { articlePublicUrl, effectiveSeo, isProductionHost, snippet, validCanonical } from '../src/lib/seo.js'

test('endereço público usa o domínio oficial e o slug confirmado', () => {
  assert.equal(articlePublicUrl('a-prosperidade'), 'https://www.logosehistoria.com.br/artigos/a-prosperidade')
  assert.equal(articlePublicUrl(''), '')
  assert.equal(isProductionHost('www.logosehistoria.com.br'), true)
  assert.equal(isProductionHost('localhost'), false)
})

test('campos vazios usam título, resumo e endereço oficial; manuais prevalecem', () => {
  const base = { title: 'Título', excerpt: 'Resumo do artigo.', content: '<p>Corpo</p>', slug: 'titulo' }
  const auto = effectiveSeo(base)
  assert.deepEqual([auto.title, auto.description, auto.canonical], ['Título', 'Resumo do artigo.', 'https://www.logosehistoria.com.br/artigos/titulo'])
  assert.deepEqual(auto.auto, { title: true, description: true, canonical: true, descriptionFromContent: false })
  const manual = effectiveSeo({ ...base, seo_title: 'SEO', seo_description: 'Descrição SEO', canonical_url: 'https://www.logosehistoria.com.br/artigos/outro' })
  assert.deepEqual([manual.title, manual.description, manual.canonical], ['SEO', 'Descrição SEO', 'https://www.logosehistoria.com.br/artigos/outro'])
  assert.equal(manual.auto.title || manual.auto.description || manual.auto.canonical, false)
})

test('sem resumo a descrição vem do texto, sem marcação; canônica inválida é ignorada', () => {
  const seo = effectiveSeo({ title: 'T', excerpt: '', content: `<h2>Seção</h2><p>${'palavra '.repeat(60)}</p><script>x()</script>`, slug: 's', canonical_url: 'javascript:alert(1)' })
  assert.ok(seo.description.length <= 160)
  assert.ok(!/[<>]/.test(seo.description))
  assert.equal(seo.auto.descriptionFromContent, true)
  assert.equal(seo.canonical, 'https://www.logosehistoria.com.br/artigos/s')
  assert.equal(validCanonical('ftp://x.org/a'), '')
  assert.equal(validCanonical('  https://exemplo.org/a?x=1 '), 'https://exemplo.org/a?x=1')
  assert.equal(snippet('curto'), 'curto')
})
