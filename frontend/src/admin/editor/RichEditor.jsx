import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { CharacterCount, Placeholder } from '@tiptap/extensions'
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state'
import { AlignCenter, AlignLeft, AlignRight, BookMarked, Bold, GraduationCap, ImagePlus, Info, Italic, Lightbulb, Link2, List, ListOrdered, Minus, Plus, Quote, Redo2, Scroll, Library, Superscript, Table2, Underline as UnderlineIcon, Undo2, Heading2, Heading3, Video } from 'lucide-react'
import { MediaPicker } from '../MediaPicker'
import { useAdmin } from '../AdminSession'
import { IMAGE_WIDTH_PRESETS, clampImageWidth, initialImageWidth } from '../../lib/editorialRules'
import { CitationDialog, FootnoteDialog, PromptDialog, TableDialog } from './dialogs'
import { BibleQuote, BlockInsert, Callout, Citation, FigureImage, Footnote, HistoryQuote, LongQuote, References, YoutubeEmbed, parseYoutubeId, tableJson } from './extensions'

function ToolbarButton({ icon: Icon, label, active, disabled, onClick }) {
  return <button type="button" className={`adm-tb ${active ? 'is-active' : ''}`} title={label} aria-label={label} aria-pressed={active ? 'true' : 'false'} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={onClick}><Icon size={17} aria-hidden="true" /></button>
}

function ContextButton({ children, label, icon: Icon, active, disabled, danger, onClick }) {
  return <button type="button" className={`adm-ctx-btn ${active ? 'is-active' : ''} ${danger ? 'is-danger' : ''}`} title={label} aria-label={label} aria-pressed={active === undefined ? undefined : String(active)} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={onClick}>{Icon ? <Icon size={15} aria-hidden="true" /> : children}</button>
}

function WidthField({ value, onCommit }) {
  const [draft, setDraft] = useState(value)
  const commit = () => { if (draft !== value && draft !== '') onCommit(clampImageWidth(draft)) }
  return <label className="adm-ctx-field">Largura<input type="number" min="20" max="100" step="5" value={draft} placeholder="auto" onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit() } }} />%</label>
}

function InsertMenu({ blocks, disabled }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const close = event => { if (event.type === 'keydown' ? event.key === 'Escape' : !ref.current?.contains(event.target)) setOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close) }
  }, [open])
  return (
    <div className="adm-insert" ref={ref}>
      <button type="button" className="adm-tb-context" aria-expanded={open} aria-haspopup="true" disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => setOpen(v => !v)}><Plus size={14} aria-hidden="true" /> Inserir</button>
      {open && <div className="adm-insert-menu">{blocks.map(({ label, icon: Icon, run }) => <button type="button" key={label} onMouseDown={event => event.preventDefault()} onClick={() => { setOpen(false); run() }}><Icon size={15} aria-hidden="true" /> {label}</button>)}</div>}
    </div>
  )
}

export default function RichEditor({ value, onChange, disabled, onInit, academic = false }) {
  const [dialog, setDialog] = useState(null) // { type, ... }
  const { can } = useAdmin()
  const anchor = useRef(null) // seleção e rolagem guardadas enquanto um diálogo está aberto
  const placed = useRef(false) // o redator já escolheu onde o cursor está?
  const editor = useEditor({
    content: value || '',
    editable: !disabled,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3, 4] }, code: false, codeBlock: false, link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } } }),
      TableKit.configure({ table: { resizable: true, cellMinWidth: 80 } }),
      BlockInsert, BibleQuote, HistoryQuote, LongQuote, Callout, References, FigureImage, YoutubeEmbed, Citation, Footnote,
      Placeholder.configure({ placeholder: 'Escreva aqui o conteúdo do artigo…' }),
      CharacterCount,
    ],
    editorProps: {
      attributes: { class: `prose adm-prose${academic ? '' : ' no-dropcap'}`, 'aria-label': 'Conteúdo do artigo' },
      // ao digitar, rola o suficiente para o cursor não ficar sob as barras de ferramentas nem sob a barra de ações
      scrollThreshold: { top: 175, bottom: 90, left: 0, right: 0 },
      scrollMargin: { top: 175, bottom: 90, left: 0, right: 0 },
      handleDoubleClickOn: (view, _pos, node, nodePos) => {
        if (node.type.name !== 'figureImage' || !view.editable) return false
        anchor.current = { bookmark: NodeSelection.create(view.state.doc, nodePos).getBookmark(), y: window.scrollY }
        setDialog({ type: 'image-edit', attrs: node.attrs })
        return true
      },
    },
    onCreate: ({ editor: instance }) => { if (onInit) onInit(instance.getHTML()) },
    onUpdate: ({ editor: instance }) => onChange(instance.getHTML()),
    onFocus: () => { placed.current = true },
    onSelectionUpdate: () => { placed.current = true },
  })
  if (!editor) return <div className="adm-editor adm-editor-loading" />
  const chain = () => editor.chain().focus()
  const words = editor.storage.characterCount?.words?.() ?? 0
  const { selection } = editor.state
  const selected = selection instanceof NodeSelection ? selection.node : null

  // Sem cursor escolhido, o bloco vai para o fim do texto (nunca salta para o início do artigo).
  const ensureCursor = () => {
    if (placed.current) return
    const { doc, schema, tr } = editor.state
    // artigo terminado em lista, tabela etc.: abre um parágrafo próprio (o bloco não entra dentro do item anterior)
    if (doc.lastChild?.type.name !== 'paragraph') tr.insert(doc.content.size, schema.nodes.paragraph.create())
    editor.view.dispatch(tr.setSelection(TextSelection.atEnd(tr.doc)))
    placed.current = true
  }
  const openDialog = payload => {
    ensureCursor()
    anchor.current = { bookmark: editor.state.selection.getBookmark(), y: window.scrollY }
    setDialog(payload)
  }
  // Fecha (confirmando ou cancelando): devolve seleção, foco e rolagem; só então aplica a alteração,
  // que rola apenas o necessário para o cursor continuar visível.
  const closeDialog = apply => {
    const saved = anchor.current
    anchor.current = null
    flushSync(() => setDialog(null))
    if (saved) editor.view.dispatch(editor.state.tr.setSelection(saved.bookmark.resolve(editor.state.doc)))
    editor.view.focus()
    if (saved) window.scrollTo({ top: saved.y, behavior: 'instant' })
    apply?.()
  }
  const insert = apply => () => { ensureCursor(); editor.view.focus(); apply() }

  const setNodeAttrs = attrs => {
    const { selection: current } = editor.state
    if (!(current instanceof NodeSelection)) return
    const tr = editor.state.tr.setNodeMarkup(current.from, undefined, { ...current.node.attrs, ...attrs })
    editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, current.from)))
  }
  const removeSelected = () => { editor.view.dispatch(editor.state.tr.deleteSelection().scrollIntoView()); editor.view.focus() }

  const insertCitation = ({ kind, text, attrs }) => {
    const node = { type: 'citation', attrs }
    const { from, to: rawTo, empty } = editor.state.selection
    // Triplo clique seleciona até o início do parágrafo seguinte: sem este ajuste, aspas e chamada iriam para a linha de baixo.
    const $raw = editor.state.doc.resolve(rawTo)
    const to = kind !== 'long' && !empty && $raw.parentOffset === 0 && $raw.depth > 0
      ? Math.max(from, Selection.findFrom(editor.state.doc.resolve($raw.before()), -1, true)?.to ?? rawTo)
      : rawTo
    const spaceBefore = pos => (/\S/.test(editor.state.doc.textBetween(Math.max(0, pos - 1), pos)) ? [{ type: 'text', text: ' ' }] : [])
    if (kind === 'long') {
      if (!empty && !text) {
        editor.chain().insertContentAt(to, [...spaceBefore(to), node]).setTextSelection({ from, to }).wrapIn('longQuote').scrollIntoView().run()
      } else {
        editor.commands.insertBlock({ type: 'longQuote', content: [{ type: 'paragraph', content: [...(text ? [{ type: 'text', text: `${text} ` }] : []), node] }] })
      }
      return
    }
    if (kind === 'short' && !text && !empty) {
      editor.chain().insertContentAt(to, '”').insertContentAt(from, '“').setTextSelection(to + 2).insertContent([{ type: 'text', text: ' ' }, node]).scrollIntoView().run()
      return
    }
    editor.commands.setTextSelection(to)
    const quoted = kind === 'short' && text ? [...spaceBefore(to), { type: 'text', text: `“${text}” ` }] : spaceBefore(to)
    editor.chain().insertContent([...quoted, node]).scrollIntoView().run()
  }

  const blocks = [
    { label: 'Imagem', icon: ImagePlus, run: () => openDialog({ type: 'image' }) },
    { label: 'Citação bíblica', icon: BookMarked, run: () => openDialog({ type: 'bible' }) },
    { label: 'Citação histórica', icon: Scroll, run: () => openDialog({ type: 'history' }) },
    { label: 'Destaque', icon: Lightbulb, run: insert(() => editor.commands.insertCallout('highlight')) },
    { label: 'Explicação', icon: Info, run: insert(() => editor.commands.insertCallout('explain')) },
    { label: 'Tabela', icon: Table2, run: () => openDialog({ type: 'table' }) },
    { label: 'Vídeo do YouTube', icon: Video, run: () => openDialog({ type: 'youtube' }) },
    { label: 'Referências', icon: Library, run: insert(() => editor.commands.insertReferences()) },
    ...(academic ? [
      { label: 'Citação acadêmica', icon: GraduationCap, run: () => openDialog({ type: 'citation' }) },
      { label: 'Nota de rodapé', icon: Superscript, run: () => openDialog({ type: 'footnote' }) },
    ] : []),
    { label: 'Separador', icon: Minus, run: insert(() => editor.commands.insertBlock({ type: 'horizontalRule' })) },
  ]

  const table = command => () => chain()[command]().run()
  const tableCan = command => editor.can()[command]()
  const quote = ['bibleQuote', 'historyQuote', 'longQuote', 'callout', 'references'].find(name => editor.isActive(name))
  const quoteNames = { bibleQuote: 'Citação bíblica', historyQuote: 'Citação histórica', longQuote: 'Citação longa', callout: 'Caixa', references: 'Referências' }

  let context = null
  if (selected?.type.name === 'figureImage') {
    const a = selected.attrs
    context = <>
      <b>Imagem</b>
      {IMAGE_WIDTH_PRESETS.map(size => <ContextButton key={size} label={`Largura de ${size}%`} active={a.displayWidth === String(size)} onClick={() => setNodeAttrs({ displayWidth: String(size) })}>{size}%</ContextButton>)}
      <WidthField key={`${selection.from}-${a.displayWidth}`} value={a.displayWidth} onCommit={size => setNodeAttrs({ displayWidth: String(size) })} />
      <span className="adm-ctx-sep" />
      <ContextButton label="Alinhar à esquerda" icon={AlignLeft} active={a.align === 'left'} onClick={() => setNodeAttrs({ align: 'left' })} />
      <ContextButton label="Centralizar" icon={AlignCenter} active={!a.align || a.align === 'center'} onClick={() => setNodeAttrs({ align: 'center' })} />
      <ContextButton label="Alinhar à direita" icon={AlignRight} active={a.align === 'right'} onClick={() => setNodeAttrs({ align: 'right' })} />
      <span className="adm-ctx-sep" />
      <ContextButton label="Legenda, crédito e texto alternativo" onClick={() => openDialog({ type: 'image-edit', attrs: a })}>Legenda e texto alternativo</ContextButton>
      <ContextButton label="Substituir imagem" onClick={() => openDialog({ type: 'image-replace' })}>Substituir</ContextButton>
      <ContextButton label="Remover do texto" danger onClick={removeSelected}>Remover</ContextButton>
    </>
  } else if (selected?.type.name === 'youtubeEmbed') {
    context = <>
      <b>Vídeo</b>
      <ContextButton label="Trocar o link do vídeo" onClick={() => openDialog({ type: 'youtube', videoId: selected.attrs.videoId })}>Trocar link</ContextButton>
      <ContextButton label="Remover vídeo" danger onClick={removeSelected}>Remover</ContextButton>
    </>
  } else if (selected?.type.name === 'citation') {
    context = <>
      <b>Citação</b>
      <ContextButton label="Editar citação e página" onClick={() => openDialog({ type: 'citation', editing: selected.attrs })}>Editar fonte e página</ContextButton>
      <ContextButton label="Remover citação" danger onClick={removeSelected}>Remover</ContextButton>
    </>
  } else if (selected?.type.name === 'footnote') {
    context = <>
      <b>Nota</b>
      <span className="adm-ctx-text">{selected.attrs.note || 'Somente fonte'}</span>
      <ContextButton label="Editar nota" onClick={() => openDialog({ type: 'footnote', editing: selected.attrs })}>Editar</ContextButton>
      <ContextButton label="Remover nota" danger onClick={removeSelected}>Remover</ContextButton>
    </>
  } else if (editor.isActive('table')) {
    context = <>
      <b>Tabela</b>
      <ContextButton label="Inserir linha acima" onClick={table('addRowBefore')}>+ Linha acima</ContextButton>
      <ContextButton label="Inserir linha abaixo" onClick={table('addRowAfter')}>+ Linha abaixo</ContextButton>
      <ContextButton label="Inserir coluna à esquerda" onClick={table('addColumnBefore')}>+ Coluna à esq.</ContextButton>
      <ContextButton label="Inserir coluna à direita" onClick={table('addColumnAfter')}>+ Coluna à dir.</ContextButton>
      <ContextButton label="Excluir linha" onClick={table('deleteRow')}>− Linha</ContextButton>
      <ContextButton label="Excluir coluna" onClick={table('deleteColumn')}>− Coluna</ContextButton>
      <ContextButton label="Mesclar as células selecionadas" disabled={!tableCan('mergeCells')} onClick={table('mergeCells')}>Mesclar</ContextButton>
      <ContextButton label="Dividir célula mesclada" disabled={!tableCan('splitCell')} onClick={table('splitCell')}>Dividir</ContextButton>
      <ContextButton label="Ativar ou desativar o cabeçalho" onClick={table('toggleHeaderRow')}>Cabeçalho</ContextButton>
      <ContextButton label="Excluir a tabela" danger onClick={table('deleteTable')}>Excluir tabela</ContextButton>
    </>
  } else if (quote) {
    const variant = editor.getAttributes('callout').variant
    context = <>
      <b>{quoteNames[quote]}</b>
      {(quote === 'bibleQuote' || quote === 'historyQuote') && <ContextButton label="Editar referência ou fonte" onClick={() => openDialog({ type: 'quote-edit', node: quote })}>Editar referência</ContextButton>}
      {quote === 'callout' && <ContextButton label="Trocar entre destaque e explicação" onClick={() => chain().updateAttributes('callout', { variant: variant === 'explain' ? 'highlight' : 'explain' }).run()}>{variant === 'explain' ? 'Mudar para destaque' : 'Mudar para explicação'}</ContextButton>}
      <ContextButton label="Excluir o bloco inteiro" danger onClick={() => chain().deleteNode(quote).run()}>Excluir bloco</ContextButton>
    </>
  }

  const replaceImage = asset => ({ src: asset.url, srcset: asset.srcset, alt: asset.alt_text, assetId: String(asset.id), width: String(asset.width), height: String(asset.height), caption: asset.caption, credit: asset.credit })

  return (
    <div className="adm-editor">
      <div className="adm-tools">
        <div className="adm-toolbar" role="toolbar" aria-label="Formatação do texto">
          <ToolbarButton icon={Heading2} label="Título (H2)" active={editor.isActive('heading', { level: 2 })} onClick={() => chain().toggleHeading({ level: 2 }).run()} />
          <ToolbarButton icon={Heading3} label="Subtítulo (H3)" active={editor.isActive('heading', { level: 3 })} onClick={() => chain().toggleHeading({ level: 3 }).run()} />
          <span className="adm-tb-sep" />
          <ToolbarButton icon={Bold} label="Negrito" active={editor.isActive('bold')} onClick={() => chain().toggleBold().run()} />
          <ToolbarButton icon={Italic} label="Itálico" active={editor.isActive('italic')} onClick={() => chain().toggleItalic().run()} />
          <ToolbarButton icon={UnderlineIcon} label="Sublinhado" active={editor.isActive('underline')} onClick={() => chain().toggleUnderline().run()} />
          <span className="adm-tb-sep" />
          <ToolbarButton icon={List} label="Lista com marcadores" active={editor.isActive('bulletList')} onClick={() => chain().toggleBulletList().run()} />
          <ToolbarButton icon={ListOrdered} label="Lista numerada" active={editor.isActive('orderedList')} onClick={() => chain().toggleOrderedList().run()} />
          <ToolbarButton icon={Quote} label="Citação" active={editor.isActive('blockquote')} onClick={() => chain().toggleBlockquote().run()} />
          <ToolbarButton icon={Link2} label="Link" active={editor.isActive('link')} onClick={() => openDialog({ type: 'link', url: editor.getAttributes('link').href || '' })} />
          <span className="adm-tb-sep" />
          <ToolbarButton icon={Undo2} label="Desfazer" disabled={!editor.can().undo()} onClick={() => chain().undo().run()} />
          <ToolbarButton icon={Redo2} label="Refazer" disabled={!editor.can().redo()} onClick={() => chain().redo().run()} />
          <InsertMenu blocks={blocks} disabled={disabled} />
        </div>
        {/* altura fixa: trocar de bloco não desloca o texto */}
        <div className="adm-contextbar" role="toolbar" aria-label="Ferramentas do item selecionado">
          {(!disabled && context) || <span className="adm-ctx-text">Clique numa imagem, vídeo, tabela ou bloco para ver as ferramentas.</span>}
        </div>
      </div>
      <div className="adm-sheet"><EditorContent editor={editor} /></div>
      <div className="adm-blocks">
        <span>Inserir bloco</span>
        {blocks.map(({ label, icon: Icon, run }) => <button type="button" key={label} className="adm-chip" onMouseDown={event => event.preventDefault()} onClick={run} disabled={disabled}><Icon size={15} aria-hidden="true" /> {label}</button>)}
      </div>
      <div className="adm-editor-foot">{words.toLocaleString('pt-BR')} {words === 1 ? 'palavra' : 'palavras'} · leitura estimada de {Math.max(1, Math.round(words / 220))} min</div>

      {dialog?.type === 'link' && (
        <PromptDialog title="Inserir link" initial={{ url: dialog.url }} fields={[{ name: 'url', label: 'Endereço (URL)', placeholder: 'https://', required: true, maxLength: 500 }]}
          extra={editor.isActive('link') ? <button type="button" className="adm-btn adm-btn-danger-ghost" onClick={() => closeDialog(() => chain().extendMarkRange('link').unsetLink().run())}>Remover link</button> : null}
          onClose={() => closeDialog()}
          onSubmit={({ url }) => {
            const href = url.trim()
            if (!/^(https?:\/\/|mailto:|\/|#)/i.test(href)) return 'Use um endereço iniciado por https://, http://, mailto: ou /.'
            closeDialog(() => editor.chain().extendMarkRange('link').setLink({ href }).scrollIntoView().run())
          }} />
      )}
      {(dialog?.type === 'bible' || dialog?.type === 'history') && (
        <PromptDialog title={dialog.type === 'bible' ? 'Citação bíblica' : 'Citação histórica'} initial={{ reference: '' }} submitLabel="Inserir" fields={[{ name: 'reference', label: dialog.type === 'bible' ? 'Referência bíblica' : 'Fonte da citação', placeholder: dialog.type === 'bible' ? 'João 3:16' : 'Autor, obra, ano', required: true, maxLength: 120, hint: 'Aparece sob a citação.' }]}
          onClose={() => closeDialog()}
          onSubmit={({ reference }) => closeDialog(() => editor.commands[dialog.type === 'bible' ? 'insertBibleQuote' : 'insertHistoryQuote'](reference.trim()))} />
      )}
      {dialog?.type === 'quote-edit' && (
        <PromptDialog title="Editar referência" initial={{ reference: editor.getAttributes(dialog.node).reference || '' }} fields={[{ name: 'reference', label: 'Referência ou fonte', required: true, maxLength: 120 }]} onClose={() => closeDialog()}
          onSubmit={({ reference }) => closeDialog(() => editor.commands.updateAttributes(dialog.node, { reference: reference.trim() }))} />
      )}
      {dialog?.type === 'table' && <TableDialog onClose={() => closeDialog()} onInsert={({ rows, cols, header }) => closeDialog(() => editor.commands.insertBlock(tableJson(rows, cols, header)))} />}
      {dialog?.type === 'youtube' && (
        <PromptDialog title="Vídeo do YouTube" initial={{ url: dialog.videoId ? `https://www.youtube.com/watch?v=${dialog.videoId}` : '' }} submitLabel={dialog.videoId ? 'Trocar' : 'Inserir'} fields={[{ name: 'url', label: 'Link do vídeo', placeholder: 'https://www.youtube.com/watch?v=…', required: true, maxLength: 300, hint: 'O vídeo usa o modo de privacidade aprimorada (youtube-nocookie).' }]} onClose={() => closeDialog()}
          onSubmit={({ url }) => { const id = parseYoutubeId(url); if (!id) return 'Não reconhecemos este link do YouTube.'; closeDialog(() => (dialog.videoId ? setNodeAttrs({ videoId: id }) : editor.commands.insertYoutube(id))) }} />
      )}
      {dialog?.type === 'image' && (
        <MediaPicker onClose={() => closeDialog()} onSelect={asset => closeDialog(() => editor.commands.insertFigure({ ...replaceImage(asset), displayWidth: String(initialImageWidth(asset.width, asset.height)), align: 'center' }))} />
      )}
      {dialog?.type === 'image-replace' && <MediaPicker onClose={() => closeDialog()} onSelect={asset => closeDialog(() => {
        // mantém largura e alinhamento; se a orientação mudar (horizontal ↔ vertical), a largura volta ao padrão equilibrado
        const old = editor.state.selection.node?.attrs || {}
        const portrait = (w, h) => Number(h) > Number(w) * 1.15
        const resized = old.displayWidth && portrait(old.width, old.height) !== portrait(asset.width, asset.height)
        setNodeAttrs({ ...replaceImage(asset), ...(resized ? { displayWidth: String(initialImageWidth(asset.width, asset.height)) } : {}) })
      })} />}
      {dialog?.type === 'image-edit' && (
        <PromptDialog title="Editar imagem" initial={{ alt: dialog.attrs?.alt || '', caption: dialog.attrs?.caption || '', credit: dialog.attrs?.credit || '' }}
          note="Vale só para esta inserção: o cadastro na Biblioteca de mídia não é alterado."
          fields={[{ name: 'alt', label: 'Texto alternativo', hint: 'Descreva a imagem para leitores de tela. Deixe em branco se for apenas decorativa.', maxLength: 220 }, { name: 'caption', label: 'Legenda', maxLength: 300 }, { name: 'credit', label: 'Crédito', maxLength: 200 }]}
          extra={<button type="button" className="adm-btn adm-btn-danger-ghost" onClick={() => closeDialog(removeSelected)}>Remover imagem</button>}
          onClose={() => closeDialog()} onSubmit={values => closeDialog(() => setNodeAttrs(values))} />
      )}
      {dialog?.type === 'citation' && (
        <CitationDialog editing={dialog.editing} hasSelection={!selection.empty} canAdd={can('articles.add_academicreference')} onClose={() => closeDialog()}
          onSubmit={result => closeDialog(() => (dialog.editing ? setNodeAttrs(result.attrs) : insertCitation(result)))} />
      )}
      {dialog?.type === 'footnote' && (
        <FootnoteDialog editing={dialog.editing} canAdd={can('articles.add_academicreference')} onClose={() => closeDialog()}
          onSubmit={attrs => closeDialog(() => {
            if (dialog.editing) { setNodeAttrs(attrs); return }
            editor.chain().setTextSelection(editor.state.selection.to).insertContent({ type: 'footnote', attrs }).scrollIntoView().run()
          })} />
      )}
    </div>
  )
}
