import test from 'node:test'
import assert from 'node:assert/strict'
import { nextTop, stickyBounds } from '../src/hooks/useDirectionalSticky.js'

test('coluna menor que a tela fica fixa abaixo do cabeçalho', () => {
  const { min, max } = stickyBounds({ navHeight: 78, viewport: 900, height: 500 })
  assert.equal(max, 102)
  assert.equal(min, 102) // sem folga para deslocar: top constante
  assert.equal(nextTop(102, 300, min, max), 102)
  assert.equal(nextTop(102, -300, min, max), 102)
})

test('coluna maior que a tela: desce acompanhando o texto, fixa a base e volta acompanhando até o topo', () => {
  const { min, max } = stickyBounds({ navHeight: 78, viewport: 800, height: 1500 })
  assert.equal(max, 102)
  assert.equal(min, 800 - 1500 - 24) // -724: base da coluna encostada na base da tela
  let top = max
  top = nextTop(top, 200, min, max); assert.equal(top, -98) // rolando para baixo
  top = nextTop(top, 5000, min, max); assert.equal(top, min) // limite: permanece
  top = nextTop(top, 0, min, max); assert.equal(top, min)
  top = nextTop(top, -100, min, max); assert.equal(top, min + 100) // inverteu: acompanha para cima
  top = nextTop(top, -5000, min, max); assert.equal(top, max) // topo visível: permanece
})

test('inversões de direção são contínuas (sem saltos)', () => {
  const { min, max } = stickyBounds({ navHeight: 78, viewport: 800, height: 1500 })
  let top = max
  const path = [120, 80, -40, -30, 200, -500, 90]
  const seen = []
  for (const delta of path) { const next = nextTop(top, delta, min, max); assert.ok(Math.abs(next - top) <= Math.abs(delta)); seen.push(next); top = next }
  assert.ok(seen.every(value => value >= min && value <= max))
})
