/**
 * Validação do cadastro de anunciante (funções puras, testadas com `node --test`).
 * Espelha AdvertiserSerializer e ad_rules.clean_phone; o servidor continua sendo a autoridade.
 */
import { onlyDigits } from './phone.js'

export const REQUIRED_FIELDS = {
  name: 'Informe o nome ou a razão social.',
  contact_name: 'Informe o responsável.',
  email: 'Informe o e-mail de contato.',
  phone: 'Informe o telefone de contato.',
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Mensagem de erro do telefone preenchido, ou '' quando válido. */
export function phoneError(value) {
  const raw = String(value ?? '').trim()
  if (/[^\d\s()+.-]/.test(raw)) return 'Use apenas números, espaços, parênteses, + e hífen.'
  let digits = onlyDigits(raw)
  const international = raw.startsWith('+') || raw.startsWith('00')
  if (raw.startsWith('00')) digits = digits.slice(2)
  if (international && !digits.startsWith('55')) return digits.length >= 8 && digits.length <= 15 ? '' : 'Telefone internacional: informe o código do país e de 8 a 15 dígitos.'
  if ((international || [12, 13].includes(digits.length)) && digits.startsWith('55')) digits = digits.slice(2)
  if (![10, 11].includes(digits.length)) return 'Telefone nacional: informe o DDD e o número (10 ou 11 dígitos).'
  const ddd = digits.slice(0, 2)
  const number = digits.slice(2)
  if (Number(ddd) < 11 || ddd[1] === '0') return 'DDD inválido.'
  if (number.length === 9 && number[0] !== '9') return 'Celulares têm 9 dígitos e começam com 9.'
  if (number.length === 8 && '01'.includes(number[0])) return 'Número de telefone fixo inválido.'
  return ''
}

/** Erros por campo; objeto vazio = pode salvar. */
export function validateAdvertiser(form) {
  const errors = {}
  for (const [field, message] of Object.entries(REQUIRED_FIELDS)) if (!String(form[field] ?? '').trim()) errors[field] = message
  if (!errors.email && !EMAIL.test(form.email.trim())) errors.email = 'Informe um e-mail válido (ex.: nome@dominio.com.br).'
  if (!errors.phone && phoneError(form.phone)) errors.phone = phoneError(form.phone)
  return errors
}

/** Campos obrigatórios ainda vazios num registro já salvo (cadastro antigo incompleto). */
export const missingRequired = item => Object.keys(REQUIRED_FIELDS).filter(field => !String(item?.[field] ?? '').trim())

/** Na edição, só a situação (ativo/inativo) mudou: pode ser salva sem completar um cadastro antigo. */
export const onlyActiveChanged = (original, form) => Boolean(original?.id) && original.active !== form.active
  && ['name', 'trade_name', 'contact_name', 'email', 'phone', 'website', 'notes'].every(field => original[field] === form[field])
