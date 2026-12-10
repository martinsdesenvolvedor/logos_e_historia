import assert from 'node:assert/strict'
import { test } from 'node:test'
import { caretAfterDigits, maskPhone, nextPhoneValue, onlyDigits } from '../src/lib/phone.js'

test('máscara nacional: celular, fixo e digitação progressiva', () => {
  assert.equal(maskPhone('47999990000'), '(47) 99999-0000')
  assert.equal(maskPhone('4733341234'), '(47) 3334-1234')
  assert.equal(maskPhone('4'), '(4')
  assert.equal(maskPhone('47'), '(47')
  assert.equal(maskPhone('479'), '(47) 9')
  assert.equal(maskPhone('479999'), '(47) 9999')
  assert.equal(maskPhone('4799999'), '(47) 9999-9')
  assert.equal(maskPhone(''), '')
  assert.equal(maskPhone('479999900001234'), '(47) 99999-0000') // excesso é descartado
})

test('colagem com ou sem formatação', () => {
  assert.equal(maskPhone('(47) 99999-0000'), '(47) 99999-0000')
  assert.equal(maskPhone('47 9 9999 0000'), '(47) 99999-0000')
  assert.equal(maskPhone('47.99999.0000'), '(47) 99999-0000')
  assert.equal(maskPhone('+55 47 99999-0000'), '+55 (47) 99999-0000')
  assert.equal(maskPhone('5547999990000'), '+55 (47) 99999-0000')
})

test('número internacional não recebe a máscara brasileira', () => {
  assert.equal(maskPhone('+1 415 555 2671'), '+14155552671')
  assert.equal(maskPhone('+351 912 345 678'), '+351912345678')
  assert.equal(maskPhone('00351912345678'), '+351912345678')
  assert.equal(maskPhone('+'), '+')
  assert.equal(maskPhone('+4915112345678'), '+4915112345678')
  assert.equal(maskPhone('+12345678901234567890'), '+123456789012345') // 15 dígitos no máximo
})

test('cursor: fica depois do dígito digitado, também no meio do número', () => {
  assert.equal(caretAfterDigits('(47) 99999-0000', 2), 3)
  assert.equal(caretAfterDigits('(47) 99999-0000', 3), 6)
  assert.equal(caretAfterDigits('(47) 99999-0000', 11), 15)
  assert.equal(caretAfterDigits('(47) 99999-0000', 0), 1)
  const typedInMiddle = nextPhoneValue('(47) 9999-0000', '(47) 98999-0000', 7) // dígito 8 digitado após "(47) 9"
  assert.equal(typedInMiddle.value, '(47) 98999-0000')
  assert.equal(typedInMiddle.caret, 7)
})

test('apagar caractere de máscara remove o dígito anterior', () => {
  const afterHyphen = nextPhoneValue('(47) 9999-0000', '(47) 99990000', 9) // Backspace sobre o hífen
  assert.equal(afterHyphen.value, '(47) 9990-000') // o dígito antes do hífen saiu; o hífen não "trava" o cursor
  const plain = nextPhoneValue('(47) 99999-0000', '(47) 99999-000', 14) // apagou o último dígito
  assert.equal(plain.value, '(47) 9999-9000')
})

test('edição de número já formatado e campo vazio', () => {
  assert.equal(nextPhoneValue('(47) 99999-0000', '').value, '')
  assert.equal(nextPhoneValue('', '4').value, '(4')
  assert.equal(onlyDigits('(47) 99999-0000'), '47999990000')
})
