import { test } from 'node:test'
import assert from 'node:assert/strict'
import { composeHome, sidebarLatest } from '../src/lib/editorial.js'

const art = (n, cover = false) => ({ slug: `a${n}`, cover_image: cover ? { url: `/m/${n}.webp` } : null })

test('Home: sem repetição entre destaque, últimos, carrossel, complementares e recentes', () => {
  const latest = Array.from({ length: 16 }, (_, i) => art(i + 1, i % 2 === 0))
  const out = composeHome({ featured: art(1), latest, mostRead: [art(9), art(3), art(5)] })
  const all = [...out.latest, ...out.carousel, ...out.complement, ...out.recent].map(a => a.slug)
  assert.equal(new Set(all).size, all.length)
  assert.ok(!all.includes('a1'))
  assert.deepEqual(out.latest.map(a => a.slug), ['a2', 'a3', 'a4', 'a5'])
  assert.ok(out.carousel.every(a => a.cover_image)) // capas reais primeiro
  assert.equal(out.carousel.length, 5)
  assert.deepEqual(out.mostRead.map(a => a.slug), ['a9', 'a3', 'a5']) // ranking real preservado
})

test('Home com poucas publicações: módulos encolhem, nada é duplicado', () => {
  const out = composeHome({ featured: art(1), latest: [art(1), art(2), art(3)], mostRead: [art(2)] })
  assert.deepEqual(out.latest.map(a => a.slug), ['a2', 'a3'])
  assert.deepEqual([out.carousel.length, out.complement.length, out.recent.length, out.mostRead.length], [0, 0, 0, 0])
})

test('Leitura: últimos sem o artigo aberto e sem os de Continue estudando', () => {
  const latest = [art(1), art(2), art(3), art(4), art(5), art(6)]
  assert.deepEqual(sidebarLatest(latest, 'a2', ['a3']).map(a => a.slug), ['a1', 'a4', 'a5', 'a6'])
})
