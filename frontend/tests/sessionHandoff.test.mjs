import test from 'node:test'
import assert from 'node:assert/strict'
import { createHandoff } from '../src/admin/sessionHandoff.js'

const makeStore = initial => { let value = initial || null; return { get: () => value, set: key => { value = key }, clear: () => { value = null } } }
const name = () => `t-${Math.random().toString(36).slice(2)}`

test('aba nova recebe a chave de outra aba que a possui', async () => {
  const channelName = name()
  const owner = createHandoff({ store: makeStore('chave-valida'), makeChannel: () => new BroadcastChannel(channelName), wait: 300 })
  const fresh = makeStore()
  const asker = createHandoff({ store: fresh, makeChannel: () => new BroadcastChannel(channelName), wait: 300 })
  assert.equal(await asker.request(), 'chave-valida')
  assert.equal(fresh.get(), 'chave-valida')
  owner.close(); asker.close()
})

test('sem nenhuma aba com a chave, ninguém responde e nada é gravado', async () => {
  const channelName = name()
  const other = createHandoff({ store: makeStore(), makeChannel: () => new BroadcastChannel(channelName), wait: 100 })
  const fresh = makeStore()
  const asker = createHandoff({ store: fresh, makeChannel: () => new BroadcastChannel(channelName), wait: 100 })
  assert.equal(await asker.request(), null)
  assert.equal(fresh.get(), null)
  other.close(); asker.close()
})

test('resposta destinada a outra aba ou com valor inválido é ignorada', async () => {
  const channelName = name()
  const rogue = new BroadcastChannel(channelName)
  const fresh = makeStore()
  const asker = createHandoff({ store: fresh, makeChannel: () => new BroadcastChannel(channelName), wait: 150, newId: () => 'eu' })
  const pending = asker.request()
  rogue.postMessage({ type: 'offer', to: 'outra', key: 'nao-e-para-mim' })
  rogue.postMessage({ type: 'offer', to: 'eu', key: 'x'.repeat(500) })
  rogue.postMessage({ type: 'offer', to: 'eu', key: 42 })
  assert.equal(await pending, null)
  assert.equal(fresh.get(), null)
  rogue.close(); asker.close()
})

test('navegador sem BroadcastChannel: devolve null sem falhar', async () => {
  const handoff = createHandoff({ store: makeStore(), makeChannel: () => { throw new Error('indisponível') } })
  assert.equal(await handoff.request(), null)
})
