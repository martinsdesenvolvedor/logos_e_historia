// Regras editoriais puras, usadas pelo editor do painel e pela página pública (sem DOM: testáveis com node).

export const IMAGE_WIDTH_PRESETS = [25, 50, 75, 100]
export const clampImageWidth = value => Math.min(100, Math.max(20, Math.round((Number(value) || 0) / 5) * 5))

/** Largura inicial equilibrada (% da coluna de leitura) conforme a orientação; imagem pequena não é ampliada. */
export function initialImageWidth(width, height, column = 680) {
  const w = Number(width) || 0
  const h = Number(height) || 0
  const base = !w || !h ? 75 : h / w > 1.15 ? 40 : w / h > 1.15 ? 75 : 55
  return w && w < column * base / 100 ? clampImageWidth(w / column * 100) : base
}

/** Larguras das colunas a partir das células da primeira linha ({ colspan, colwidth: "120,80" }); 0 = livre. */
export function columnWidths(cells) {
  const widths = []
  cells.forEach(({ colspan, colwidth }) => {
    const parts = String(colwidth || '').split(',')
    for (let i = 0; i < (Number(colspan) || 1); i += 1) widths.push(Number(parts[i]) || 0)
  })
  return widths
}

const PARTICLES = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'van', 'von'])
const capitalize = word => word.charAt(0).toLocaleUpperCase('pt-BR') + word.slice(1).toLocaleLowerCase('pt-BR')

/** "SOUZA, João" → "Souza". Sigla de instituição (IBGE) permanece como foi cadastrada. */
export function authorSurname(name) {
  const [surname] = String(name).split(',')
  const clean = surname.trim()
  if (clean !== clean.toLocaleUpperCase('pt-BR')) return clean
  if (!String(name).includes(',') && clean.length <= 5 && !clean.includes(' ')) return clean
  return clean.split(/\s+/).map((word, i) => (i && PARTICLES.has(word.toLocaleLowerCase('pt-BR')) ? word.toLocaleLowerCase('pt-BR') : capitalize(word))).join(' ')
}

export function pageText(page, pageEnd) {
  const start = String(page || '').trim()
  const end = String(pageEnd || '').trim()
  if (!start) return ''
  return end && end !== start ? `p. ${start}-${end}` : `p. ${start}`
}

function callName(ref, mode) {
  const names = String(ref.authors || '').split(';').map(n => n.trim()).filter(Boolean).map(authorSurname)
  if (!names.length) {
    const words = String(ref.title || '').trim().split(/\s+/)
    const head = /^(o|a|os|as|um|uma|the)$/i.test(words[0] || '') ? words.slice(0, 2) : words.slice(0, 1)
    return `${head.join(' ')}${words.length > head.length ? '…' : ''}`
  }
  if (names.length > 3) return `${names[0]} et al.`
  if (mode === 'narrative' && names.length > 1) return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`
  return names.join('; ')
}

/** Chamada autor-data (ABNT NBR 10520:2023). Ano e página só aparecem quando informados. */
export function citationLabel(ref, { mode = 'parenthetical', page = '', pageEnd = '', locator = '' } = {}) {
  const details = [String(ref.year || '').trim(), pageText(page, pageEnd), String(locator || '').trim()].filter(Boolean)
  const name = callName(ref, mode)
  if (mode === 'narrative') return details.length ? `${name} (${details.join(', ')})` : name
  return `(${[name, ...details].join(', ')})`
}

/** Crédito da imagem como aparece ao leitor: "Fonte: …" (sem duplicar quando o autor já digitou o prefixo). Não altera o dado gravado. */
export const creditLine = credit => {
  const text = String(credit || '').trim()
  if (!text) return ''
  return /^fontes?\s*:/i.test(text) ? text : `Fonte: ${text}`
}

export const LONG_CAPTION = 110 // acima disto a legenda fica alinhada à esquerda, dentro da largura da imagem
export const isLongCaption = caption => String(caption || '').trim().length > LONG_CAPTION
