import test from 'node:test'
import assert from 'node:assert/strict'
import { safeReturn } from '../src/lib/returnTo.js'

test('aceita rotas internas com busca e âncora', () => {
  assert.equal(safeReturn('/artigos/x?pagina=2#comments-title'), '/artigos/x?pagina=2#comments-title')
  assert.equal(safeReturn('/artigos?categoria=a&ordem=lidos'), '/artigos?categoria=a&ordem=lidos')
})
test('rejeita destinos externos e perigosos', () => {
  for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', '/a\nb', '\\evil', '', null, undefined, 5, '/\t/evil.com', 'artigos'])
    assert.equal(safeReturn(bad), null, String(bad))
})
test('evita laços e áreas restritas', () => {
  for (const bad of ['/entrar', '/entrar?x=1', '/cadastro', '/ativar/a/b', '/painel-admin/', '/painel-admin/artigos'])
    assert.equal(safeReturn(bad), null, bad)
  assert.equal(safeReturn('/entrarx'), '/entrarx')
})
