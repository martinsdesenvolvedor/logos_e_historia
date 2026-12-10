import assert from 'node:assert/strict'
import { test } from 'node:test'
import { missingRequired, onlyActiveChanged, phoneError, validateAdvertiser } from '../src/lib/advertiser.js'

const full = { id: 1, name: 'Editora', trade_name: '', contact_name: 'Ana', email: 'ana@x.example', phone: '(47) 99999-0000', website: '', notes: '', active: true }

test('cadastro completo sem opcionais passa', () => assert.deepEqual(validateAdvertiser(full), {}))

test('cada obrigatório vazio ou só com espaços é apontado no próprio campo', () => {
  for (const field of ['name', 'contact_name', 'email', 'phone']) {
    for (const value of ['', '   ']) assert.deepEqual(Object.keys(validateAdvertiser({ ...full, [field]: value })), [field])
  }
  assert.equal(Object.keys(validateAdvertiser({ ...full, name: '', contact_name: '', email: '', phone: '' })).length, 4)
})

test('e-mail e telefone inválidos; fixo, celular e internacional válidos', () => {
  for (const email of ['ana', 'ana@', 'ana@dominio', 'a b@x.com']) assert.ok(validateAdvertiser({ ...full, email }).email, email)
  for (const phone of ['12', 'abc', '(00) 99999-0000', '(47) 89999-0000', '()', '+1 23']) assert.ok(phoneError(phone), phone)
  for (const phone of ['(47) 99999-0000', '(47) 3334-1234', '+44 20 7946 0958', '+55 (47) 99999-0000', '4733341234']) assert.equal(phoneError(phone), '', phone)
})

test('cadastro antigo: só a situação pode mudar sem completar', () => {
  const old = { ...full, contact_name: '', email: '', phone: '' }
  assert.deepEqual(missingRequired(old), ['contact_name', 'email', 'phone'])
  assert.equal(onlyActiveChanged(old, { ...old, active: false }), true)
  assert.equal(onlyActiveChanged(old, { ...old, active: false, notes: 'x' }), false)
  assert.equal(onlyActiveChanged(old, old), false)
  assert.equal(onlyActiveChanged(null, full), false)
})
