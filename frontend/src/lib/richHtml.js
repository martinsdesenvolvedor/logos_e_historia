// Acabamento do HTML editorial no momento da leitura (página pública, pré-visualização e perfis):
// tabelas em contêiner próprio com as larguras salvas, notas de rodapé numeradas e citações ligadas às referências.
// O conteúdo já chega sanitizado pelo servidor; aqui só se usam textContent e atributos (nenhum HTML vindo de dados).
import { citationLabel, columnWidths, creditLine, isLongCaption } from './editorialRules.js'

const FREE_COLUMN = 130 // largura mínima legível de coluna sem tamanho definido (a tabela rola no próprio contêiner)

function dressTable(doc, table) {
  const firstRow = table.querySelector('tr')
  const widths = columnWidths([...(firstRow?.children || [])].map(cell => ({ colspan: cell.getAttribute('colspan'), colwidth: cell.getAttribute('colwidth') })))
  const sized = widths.reduce((sum, w) => sum + w, 0)
  table.querySelector(':scope > colgroup')?.remove()
  if (sized) {
    const group = doc.createElement('colgroup')
    widths.forEach(width => { const col = doc.createElement('col'); if (width) col.setAttribute('style', `width:${width}px`); group.appendChild(col) })
    table.insertBefore(group, table.firstChild)
    table.classList.add('is-sized')
    const free = widths.filter(w => !w).length
    table.setAttribute('style', free ? `min-width:${sized + free * FREE_COLUMN}px` : `width:${sized}px`)
  } else if (widths.length > 2) {
    table.setAttribute('style', `min-width:${widths.length * 7}rem`)
  }
  const wrapper = doc.createElement('div')
  wrapper.className = 'table-scroll'
  table.replaceWith(wrapper)
  wrapper.appendChild(table)
}

// "et al." em itálico sem montar HTML a partir de dados
function fillText(doc, element, text) {
  element.textContent = ''
  String(text).split(/(et al\.)/).forEach(piece => {
    if (!piece) return
    if (piece !== 'et al.') { element.appendChild(doc.createTextNode(piece)); return }
    const em = doc.createElement('em'); em.textContent = piece; element.appendChild(em)
  })
}

// Legenda numa linha e "Fonte: crédito" em outra (apresentação: o crédito gravado não muda); legenda longa fica à esquerda
function dressCaption(caption) {
  const credit = caption.querySelector(':scope > .credit')
  if (credit) credit.textContent = creditLine(credit.textContent)
  const text = [...caption.childNodes].filter(node => node !== credit).map(node => node.textContent).join('')
  caption.classList.toggle('is-long', isLongCaption(text))
}

const locatorOf = element => ({ mode: element.getAttribute('data-mode') || 'parenthetical', page: element.getAttribute('data-page') || '', pageEnd: element.getAttribute('data-page-end') || '', locator: element.getAttribute('data-locator') || '' })

export function enhanceRichHtml(html, references = []) {
  if (!html || typeof DOMParser === 'undefined' || !/<table|<figcaption|class="(citation|footnote)"/.test(html)) return { html: html || '', notes: [] }
  const doc = new DOMParser().parseFromString(html, 'text/html')
  // "ids" reúne registros de uma mesma fonte cadastrada em duplicidade: todos apontam para a entrada única da lista
  const byId = new Map(references.flatMap(ref => [ref.id, ...(ref.ids || [])].map(id => [String(id), ref])))
  doc.querySelectorAll('table').forEach(table => dressTable(doc, table))
  doc.querySelectorAll('figure.figure figcaption').forEach(caption => dressCaption(caption))
  doc.querySelectorAll('span.citation[data-ref-id]').forEach(span => {
    const ref = byId.get(span.getAttribute('data-ref-id'))
    if (!ref) return // referência indisponível: mantém o texto gravado no artigo
    const link = doc.createElement('a')
    link.setAttribute('href', `#referencia-${ref.id}`)
    fillText(doc, link, citationLabel(ref, locatorOf(span)))
    span.textContent = ''
    span.appendChild(link)
  })
  const notes = []
  doc.querySelectorAll('sup.footnote').forEach(sup => {
    const number = notes.length + 1
    const ref = byId.get(sup.getAttribute('data-ref-id'))
    const source = ref ? citationLabel(ref, { ...locatorOf(sup), mode: 'parenthetical' }) : ''
    notes.push({ number, text: sup.getAttribute('data-note') || '', source, refId: ref?.id || null })
    const link = doc.createElement('a')
    link.setAttribute('href', `#nota-${number}`)
    link.setAttribute('id', `chamada-${number}`)
    link.setAttribute('aria-label', `Nota de rodapé ${number}`)
    link.textContent = String(number)
    sup.textContent = ''
    sup.appendChild(link)
  })
  return { html: doc.body.innerHTML, notes }
}
