import { Extension, Node, mergeAttributes } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { clampImageWidth, creditLine, isLongCaption } from '../../lib/editorialRules'

/**
 * Blocos editoriais próprios. Cada bloco grava HTML semântico com classes da lista permitida no backend
 * (articles/admin_api/sanitizer.py); o mesmo CSS estiliza o editor e o site público.
 */

const QUOTES = ['bibleQuote', 'historyQuote', 'longQuote']
const WRAPPABLE = [...QUOTES, 'callout']

/**
 * Inserção única de blocos: no ponto do cursor, sem apagar o que está selecionado.
 * Bloco de texto → cursor dentro dele. Imagem, vídeo e separador → cursor num parágrafo logo abaixo.
 */
export const BlockInsert = Extension.create({
  name: 'blockInsert',
  addCommands() {
    return {
      insertBlock: json => ({ state, tr, commands }) => {
        const { selection } = state
        if (!selection.empty && selection instanceof TextSelection && WRAPPABLE.includes(json.type) && commands.wrapIn(json.type, json.attrs)) {
          tr.scrollIntoView()
          return true
        }
        const node = state.schema.nodeFromJSON(json)
        if (selection instanceof NodeSelection) {
          tr.insert(selection.to, node)
        } else {
          const $at = TextSelection.near(tr.doc.resolve(selection.to), -1).$from
          let escape = 0 // dentro de citação (ou tabela, para outra tabela) o bloco vai para depois dela
          for (let depth = $at.depth; depth > 0; depth -= 1) {
            const name = $at.node(depth).type.name
            if (QUOTES.includes(name) || (name === 'table' && node.type.name === 'table')) escape = depth
          }
          if (escape) tr.insert($at.after(escape), node)
          else { tr.setSelection(TextSelection.create(tr.doc, $at.pos)); tr.replaceSelectionWith(node, false) }
        }
        let pos = -1
        tr.doc.descendants((child, childPos) => { if (child === node) pos = childPos; return pos < 0 })
        if (pos >= 0 && (node.isLeaf || node.isAtom)) {
          const after = pos + node.nodeSize
          const next = tr.doc.resolve(after).nodeAfter
          if (!(next && next.type.name === 'paragraph' && !next.content.size)) tr.insert(after, state.schema.nodes.paragraph.create())
          tr.setSelection(TextSelection.near(tr.doc.resolve(after + 1), 1))
        } else if (pos >= 0) {
          const inside = json.type === 'references' ? [pos + node.nodeSize - 1, -1] : [pos + 1, 1]
          tr.setSelection(TextSelection.near(tr.doc.resolve(inside[0]), inside[1]))
        }
        tr.scrollIntoView()
        return true
      },
    }
  },
})

/** Tabela nativa do TipTap (sem estrutura paralela). */
export function tableJson(rows, cols, header) {
  const cell = type => ({ type, content: [{ type: 'paragraph' }] })
  return { type: 'table', content: Array.from({ length: rows }, (_, row) => ({ type: 'tableRow', content: Array.from({ length: cols }, () => cell(header && row === 0 ? 'tableHeader' : 'tableCell')) })) }
}

const bibleLike = (name, cssClass, label) => Node.create({
  name,
  group: 'block',
  content: 'paragraph+',
  defining: true,
  addAttributes() {
    return { reference: { default: '', parseHTML: el => el.getAttribute('data-ref') || el.querySelector('cite')?.textContent || '', renderHTML: attrs => (attrs.reference ? { 'data-ref': attrs.reference } : {}) } }
  },
  parseHTML() { return [{ tag: `blockquote.${cssClass}`, priority: 1000, contentElement: el => el.querySelector('cite') ? (() => { const clone = el.cloneNode(true); clone.querySelector('cite')?.remove(); return clone })() : el }] },
  renderHTML({ HTMLAttributes }) { return ['blockquote', mergeAttributes({ class: cssClass }, HTMLAttributes), 0] },
  addCommands() {
    return {
      [`insert${label}`]: reference => ({ commands }) => commands.insertBlock({ type: name, attrs: { reference }, content: [{ type: 'paragraph' }] }),
    }
  },
})

export const BibleQuote = bibleLike('bibleQuote', 'quote-bible', 'BibleQuote')
export const HistoryQuote = bibleLike('historyQuote', 'quote-history', 'HistoryQuote')

/** Citação direta longa (mais de três linhas): recuada, em corpo menor e sem aspas. */
export const LongQuote = Node.create({
  name: 'longQuote',
  group: 'block',
  content: 'paragraph+',
  defining: true,
  parseHTML() { return [{ tag: 'blockquote.quote-long', priority: 1000 }] },
  renderHTML() { return ['blockquote', { class: 'quote-long' }, 0] },
})

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return { variant: { default: 'highlight', parseHTML: el => (el.classList.contains('callout-explain') ? 'explain' : 'highlight'), renderHTML: () => ({}) } }
  },
  parseHTML() { return [{ tag: 'div.callout', priority: 1000 }] },
  renderHTML({ node }) { return ['div', { class: `callout callout-${node.attrs.variant}` }, 0] },
  addCommands() {
    return { insertCallout: variant => ({ commands }) => commands.insertBlock({ type: 'callout', attrs: { variant }, content: [{ type: 'paragraph' }] }) }
  },
})

export const References = Node.create({
  name: 'references',
  group: 'block',
  content: 'block+',
  defining: true,
  parseHTML() { return [{ tag: 'div.references', priority: 1000 }] },
  renderHTML() { return ['div', { class: 'references' }, 0] },
  addCommands() {
    return {
      insertReferences: () => ({ commands }) => commands.insertBlock({
        type: 'references',
        content: [{ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Referências' }] }, { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }],
      }),
    }
  },
})

const imageAttributes = a => ({ src: a.src, ...(a.srcset ? { srcset: a.srcset, sizes: '(max-width: 820px) 100vw, 820px' } : {}), alt: a.alt || '', ...(a.width ? { width: String(a.width) } : {}), ...(a.height ? { height: String(a.height) } : {}), loading: 'lazy', ...(a.assetId ? { 'data-asset-id': String(a.assetId) } : {}) })
const figureAttributes = a => ({ class: 'figure', ...(a.displayWidth ? { 'data-width': String(a.displayWidth) } : {}), ...(a.align ? { 'data-align': a.align } : {}) })

/** Exibição da figura no editor, com a alça de redimensionamento (a alça não é gravada). */
function figureView({ node, editor, getPos }) {
  let current = node
  const dom = document.createElement('figure')
  const frame = document.createElement('span')
  const img = document.createElement('img')
  const handle = document.createElement('span')
  const caption = document.createElement('figcaption')
  frame.className = 'fig-frame'
  handle.className = 'fig-handle'
  handle.title = 'Arraste para redimensionar'
  img.draggable = false
  frame.append(img, handle)
  dom.append(frame, caption)

  const paint = () => {
    const a = current.attrs
    const selected = dom.classList.contains('ProseMirror-selectednode')
    dom.className = `figure${selected ? ' ProseMirror-selectednode' : ''}`
    for (const [name, value] of [['data-width', a.displayWidth], ['data-align', a.align]]) {
      if (value) dom.setAttribute(name, String(value))
      else dom.removeAttribute(name)
    }
    Object.entries(imageAttributes(a)).forEach(([name, value]) => { if (img.getAttribute(name) !== value) img.setAttribute(name, value) })
    caption.textContent = a.caption || ''
    caption.classList.toggle('is-long', isLongCaption(a.caption))
    if (a.credit) { const credit = document.createElement('span'); credit.className = 'credit'; credit.textContent = creditLine(a.credit); caption.append(credit) }
    caption.hidden = !a.caption && !a.credit
  }
  paint()

  handle.addEventListener('pointerdown', event => {
    if (!editor.isEditable) return
    event.preventDefault()
    editor.commands.setNodeSelection(getPos())
    const startX = event.clientX
    const startWidth = frame.getBoundingClientRect().width
    const column = editor.view.dom.clientWidth || 1
    const factor = current.attrs.align === 'left' ? 1 : current.attrs.align === 'right' ? -1 : 2
    let width = null
    const move = e => {
      width = clampImageWidth((startWidth + (e.clientX - startX) * factor) / column * 100)
      dom.setAttribute('data-width', String(width))
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      if (width === null) return
      const pos = getPos()
      const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, displayWidth: String(width) })
      editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  })

  return {
    dom,
    update: updated => { if (updated.type !== current.type) return false; current = updated; paint(); return true },
    stopEvent: event => event.target === handle,
    ignoreMutation: () => true,
  }
}

export const FigureImage = Node.create({
  name: 'figureImage',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    const attr = () => ({ default: '' })
    return { src: attr(), srcset: attr(), alt: attr(), assetId: attr(), width: attr(), height: attr(), caption: attr(), credit: attr(), displayWidth: attr(), align: attr() }
  },
  parseHTML() {
    return [{
      tag: 'figure',
      priority: 1000,
      getAttrs: el => {
        const img = el.querySelector('img')
        if (!img) return false
        const credit = el.querySelector('figcaption .credit')
        const caption = el.querySelector('figcaption')
        let captionText = ''
        if (caption) { const clone = caption.cloneNode(true); clone.querySelector('.credit')?.remove(); captionText = clone.textContent.trim() }
        return { src: img.getAttribute('src') || '', srcset: img.getAttribute('srcset') || '', alt: img.getAttribute('alt') || '', assetId: img.getAttribute('data-asset-id') || '', width: img.getAttribute('width') || '', height: img.getAttribute('height') || '', caption: captionText, credit: credit?.textContent.trim() || '', displayWidth: el.getAttribute('data-width') || '', align: el.getAttribute('data-align') || '' }
      },
    }]
  },
  renderHTML({ node }) {
    const a = node.attrs
    const caption = []
    if (a.caption) caption.push(a.caption)
    if (a.credit) caption.push(['span', { class: 'credit' }, a.credit])
    return ['figure', figureAttributes(a), ['img', imageAttributes(a)], ...(caption.length ? [['figcaption', ...caption]] : [])]
  },
  addNodeView() { return figureView },
  addCommands() {
    return {
      insertFigure: attrs => ({ commands }) => commands.insertBlock({ type: 'figureImage', attrs }),
    }
  },
})

const YT_ID = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([A-Za-z0-9_-]{6,20})/
export const parseYoutubeId = url => (url.match(YT_ID) || [])[1] || ''

export const YoutubeEmbed = Node.create({
  name: 'youtubeEmbed',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() { return { videoId: { default: '' } } },
  parseHTML() {
    return [{ tag: 'div.video-embed', priority: 1000, getAttrs: el => { const id = parseYoutubeId(el.querySelector('iframe')?.getAttribute('src') || ''); return id ? { videoId: id } : false } }]
  },
  renderHTML({ node }) {
    return ['div', { class: 'video-embed' }, ['iframe', { src: `https://www.youtube-nocookie.com/embed/${node.attrs.videoId}`, title: 'Vídeo do YouTube', allowfullscreen: 'true', loading: 'lazy', referrerpolicy: 'strict-origin-when-cross-origin' }]]
  },
  addCommands() {
    return { insertYoutube: videoId => ({ commands }) => commands.insertBlock({ type: 'youtubeEmbed', attrs: { videoId } }) }
  },
})

const dataAttr = name => ({ default: '', parseHTML: el => el.getAttribute(name) || '', renderHTML: () => ({}) })
const dataOf = pairs => Object.fromEntries(pairs.filter(([, value]) => value))

/** Chamada autor-data ligada a uma Referência acadêmica já cadastrada. */
export const Citation = Node.create({
  name: 'citation',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { refId: dataAttr('data-ref-id'), mode: dataAttr('data-mode'), page: dataAttr('data-page'), pageEnd: dataAttr('data-page-end'), locator: dataAttr('data-locator'), label: { default: '', parseHTML: el => el.textContent, renderHTML: () => ({}) } }
  },
  parseHTML() { return [{ tag: 'span.citation[data-ref-id]', priority: 1000 }] },
  renderHTML({ node }) {
    const a = node.attrs
    return ['span', { class: 'citation', ...dataOf([['data-ref-id', a.refId], ['data-mode', a.mode], ['data-page', a.page], ['data-page-end', a.pageEnd], ['data-locator', a.locator]]) }, a.label]
  },
  renderText({ node }) { return node.attrs.label },
})

/** Nota de rodapé: só o texto é gravado; o número vem da posição (CSS no editor, gerado na leitura). */
export const Footnote = Node.create({
  name: 'footnote',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { note: dataAttr('data-note'), refId: dataAttr('data-ref-id'), page: dataAttr('data-page'), pageEnd: dataAttr('data-page-end'), locator: dataAttr('data-locator') }
  },
  parseHTML() { return [{ tag: 'sup.footnote', priority: 1000 }] },
  renderHTML({ node }) {
    const a = node.attrs
    return ['sup', { class: 'footnote', ...dataOf([['data-note', a.note], ['data-ref-id', a.refId], ['data-page', a.page], ['data-page-end', a.pageEnd], ['data-locator', a.locator]]) }]
  },
})
