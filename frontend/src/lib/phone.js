/**
 * Máscara de telefone do painel (funções puras, testadas com `node --test`).
 * Brasil: (DD) NNNNN-NNNN (celular) ou (DD) NNNN-NNNN (fixo), digitando só números. Internacional: "+" e código do país, sem máscara brasileira.
 * O servidor revalida e normaliza (articles/ad_rules.clean_phone); aqui só se ajuda a digitar.
 */
export const onlyDigits = value => String(value ?? '').replace(/\D/g, '')

const international = raw => {
  const text = String(raw ?? '').trim()
  const digits = onlyDigits(text)
  return (text.startsWith('+') && !digits.startsWith('55')) || (text.startsWith('00') && !digits.slice(2).startsWith('55'))
}

function formatNational(digits) {
  const d = digits.slice(0, 11)
  if (d.length <= 2) return d ? `(${d}` : ''
  const head = d.length === 11 ? d.slice(2, 7) : d.slice(2, 6)
  const tail = d.length === 11 ? d.slice(7) : d.slice(6)
  return `(${d.slice(0, 2)}) ${head}${tail ? `-${tail}` : ''}`
}

/** Aplica a máscara ao texto digitado ou colado (com ou sem formatação). */
export function maskPhone(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  if (international(text)) {
    const digits = onlyDigits(text.startsWith('00') ? text.slice(2) : text).slice(0, 15)
    return `+${digits}`
  }
  let digits = onlyDigits(text)
  const explicit55 = text.startsWith('+') || (digits.length > 11 && digits.startsWith('55'))
  if (explicit55 && digits.startsWith('55')) {
    digits = digits.slice(2)
    const national = formatNational(digits)
    return `+55${national ? ` ${national}` : ''}`
  }
  return formatNational(digits)
}

/** Posição do cursor no texto mascarado, logo após o `count`-ésimo dígito (0 = antes do primeiro). */
export function caretAfterDigits(masked, count) {
  if (count <= 0) return masked.startsWith('+') ? 1 : masked.startsWith('(') ? 1 : 0
  let seen = 0
  for (let i = 0; i < masked.length; i++) {
    if (/\d/.test(masked[i])) {
      seen += 1
      if (seen === count) return i + 1
    }
  }
  return masked.length
}

/**
 * Próximo valor do campo e posição do cursor a partir do que o navegador entregou.
 * Apagar um caractere de máscara (parêntese, espaço, hífen) remove o dígito anterior, em vez de ficar travado.
 */
export function nextPhoneValue(previous, raw, caret = raw.length) {
  let text = raw
  let position = caret
  const removedMaskOnly = raw.length < previous.length && onlyDigits(raw) === onlyDigits(previous)
  if (removedMaskOnly) {
    const digitsBefore = onlyDigits(raw.slice(0, caret)).length
    if (digitsBefore > 0) {
      const dropAt = caretAfterDigits(previous, digitsBefore) - 1
      text = previous.slice(0, dropAt) + previous.slice(dropAt + 1)
      position = Math.max(0, dropAt)
    }
  }
  const digitsBefore = onlyDigits(text.slice(0, position)).length
  const value = maskPhone(text)
  return { value, caret: caretAfterDigits(value, digitsBefore) }
}
