import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SEARCH_SCOPES, readSearch, reformulationTips, searchApiPath, searchPageHref, snippetParts, suggestPath, visibleFacets, visibleRanges, visibleTabs, yearLabel } from '../src/lib/search.js'

test('lê a pesquisa da URL e descarta valores inválidos ou vazios', () => {
  const state = readSearch(new URLSearchParams('q=  Lutero &tipo=personagens&ordem=xyz&page=-3&seculo=16&autor=&idioma=latim'))
  assert.deepEqual(state, { q: 'Lutero', tipo: 'personagens', ordem: '', abrangencia: '', page: 1, filters: { seculo: '16', idioma: 'latim' } })
  assert.equal(readSearch(new URLSearchParams(`q=${'a'.repeat(300)}`)).q.length, 120)
})

test('monta o caminho da API com paginação do servidor e filtros combinados', () => {
  const path = searchApiPath({ q: 'martinho lutero', tipo: 'documentos', ordem: 'cronologica', page: 3, filters: { seculo: '16', ano_de: '-500' } }, 20)
  const params = new URLSearchParams(path.split('?')[1])
  assert.equal(path.split('?')[0], '/search/')
  assert.equal(params.get('q'), 'martinho lutero')
  assert.equal(params.get('pagina'), '3')
  assert.equal(params.get('por_pagina'), '20')
  assert.equal(params.get('ano_de'), '-500')
  assert.equal(new URLSearchParams(searchApiPath({ q: 'x', page: 1, filters: {} }).split('?')[1]).get('pagina'), null)
})

test('links da navegação e sugestões só a partir de 2 caracteres', () => {
  assert.equal(searchPageHref(' Concílio de Niceia '), '/pesquisa?q=Conc%C3%ADlio%20de%20Niceia')
  assert.equal(searchPageHref('  '), '/pesquisa')
  assert.equal(suggestPath('a'), null)
  assert.equal(suggestPath('ag'), '/search/suggest/?q=ag')
})

test('filtros exibidos apenas com opções reais ou já aplicados', () => {
  const facets = { categories: [{ slug: 'igreja', name: 'Igreja', count: 3 }], periods: [], centuries: [], has_author: false, has_published: true }
  assert.deepEqual(visibleFacets(facets, {}).map(g => g.param), ['categoria'])
  assert.deepEqual(visibleFacets(facets, { periodo: 'medieval' }).map(g => g.param), ['categoria', 'periodo'])
  assert.equal(visibleFacets(facets)[0].options[0].label, 'Igreja (3)')
  assert.deepEqual(visibleRanges(facets, {}), { author: false, years: false, published: true })
  assert.deepEqual(visibleRanges({}, { autor: 'agostinho', ano_ate: '400' }), { author: true, years: true, published: false })
})

test('abas: Todos com o total real e somente tipos com resultados (mais a aba ativa)', () => {
  const tabs = [{ slug: 'artigos', label: 'Artigos', count: 4 }, { slug: 'temas', label: 'Temas', count: 0 }, { slug: 'eventos', label: 'Eventos', count: 1 }]
  assert.deepEqual(visibleTabs(tabs).map(t => [t.slug, t.count]), [['', 5], ['artigos', 4], ['eventos', 1]])
  assert.deepEqual(visibleTabs(tabs, 'temas').map(t => t.slug), ['', 'artigos', 'temas', 'eventos'])
})

test('trechos com destaque viram texto simples (sem HTML), e datas a.C. são legíveis', () => {
  const parts = snippetParts([['… a ', false], ['<img src=x onerror=alert(1)>', true], ['', true], 'inválido'])
  assert.deepEqual(parts, [{ key: 0, text: '… a ', highlighted: false }, { key: 1, text: '<img src=x onerror=alert(1)>', highlighted: true }])
  assert.deepEqual(snippetParts(null), [])
  assert.equal(yearLabel('-490'), '490 a.C.')
  assert.equal(yearLabel('1517'), '1517')
  assert.equal(yearLabel(''), '')
})

test('dicas de reformulação conforme a pesquisa sem resultados', () => {
  const tips = reformulationTips({ q: '"concilio de niceia primeiro"', tipo: 'livros', filters: { seculo: '4' } })
  assert.ok(tips.some(t => t.includes('filtros')))
  assert.ok(tips.some(t => t.includes('Todos')))
  assert.ok(tips.some(t => t.includes('aspas')))
  assert.ok(tips.some(t => t.includes('menos palavras')))
  assert.equal(reformulationTips({ q: 'x', tipo: '', filters: {} }).length, 2)
})

test('abrangência: padrão “Todos os resultados”, valores inválidos descartados e parâmetro preservado na URL da API', () => {
  assert.deepEqual(SEARCH_SCOPES.map(s => s.value), ['', 'principais', 'exata'])
  assert.equal(readSearch(new URLSearchParams('q=salvação&abrangencia=principais')).abrangencia, 'principais')
  assert.equal(readSearch(new URLSearchParams('q=salvação&abrangencia=semantica')).abrangencia, '')
  const params = new URLSearchParams(searchApiPath({ q: 'salvação', abrangencia: 'exata', page: 2, filters: { tema: 'soteriologia' } }).split('?')[1])
  assert.equal(params.get('abrangencia'), 'exata')
  assert.equal(params.get('tema'), 'soteriologia')
  assert.equal(new URLSearchParams(searchApiPath({ q: 'x', abrangencia: '', page: 1, filters: {} }).split('?')[1]).get('abrangencia'), null)
  assert.ok(reformulationTips({ q: 'x', tipo: '', abrangencia: 'exata', filters: {} }).some(t => t.includes('Todos os resultados')))
})
