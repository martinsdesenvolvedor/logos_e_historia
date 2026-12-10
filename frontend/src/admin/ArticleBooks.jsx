import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, BookOpen, Check, Loader2, Plus, Search, Trash2, X } from 'lucide-react'
import { api, request } from './adminApi'
import { ConfirmDialog, useToast } from './ui'

/**
 * Bibliografia recomendada do artigo (editor): "+ Adicionar referência" → busca por título ou autor → seleção.
 * Cada alteração é gravada na hora (lista inteira, na ordem exibida). Em artigo publicado, a primeira alteração da
 * sessão pede confirmação, porque a bibliografia pública muda imediatamente.
 */
export function ArticleBooks({ articleId, published, canWrite, canCreateBooks }) {
  const toast = useToast()
  const [rows, setRows] = useState([])
  const [status, setStatus] = useState('loading') // loading | ready | saving | saved | error
  const [adding, setAdding] = useState(false)
  const [pending, setPending] = useState(null) // lista aguardando confirmação (artigo publicado)
  const confirmed = useRef(false)
  const noteTimer = useRef(0)

  useEffect(() => {
    if (!articleId) { setStatus('ready'); return }
    let active = true
    setStatus('loading')
    api.get(`/articles/${articleId}/books/`).then(data => { if (active) { setRows(data); setStatus('ready') } }).catch(() => active && setStatus('error'))
    return () => { active = false }
  }, [articleId])

  const persist = useCallback(async (next, { confirm = confirmed.current } = {}) => {
    setStatus('saving')
    try {
      const saved = await putBooks(articleId, next, confirm)
      setRows(saved)
      setStatus('saved')
    } catch (error) {
      if (error.code === 'confirmation_required') { setPending(next); setStatus('ready'); return }
      toast(error.message, 'error')
      setStatus('error')
      api.get(`/articles/${articleId}/books/`).then(setRows).catch(() => {})
    }
  }, [articleId, toast])

  const apply = next => {
    setRows(next) // resposta imediata na tela
    if (published && !confirmed.current) { setPending(next); return }
    persist(next)
  }
  const add = book => { if (rows.some(row => row.book.id === book.id)) return; apply([...rows, { id: `novo-${book.id}`, book, note: '', order: rows.length }]); toast(`“${book.title}” adicionado às referências.`) }
  const remove = index => apply(rows.filter((_, i) => i !== index))
  const move = (index, delta) => { const next = [...rows]; const [item] = next.splice(index, 1); next.splice(index + delta, 0, item); apply(next) }
  const setNote = (index, note) => {
    const next = rows.map((row, i) => (i === index ? { ...row, note } : row))
    setRows(next)
    window.clearTimeout(noteTimer.current)
    noteTimer.current = window.setTimeout(() => apply(next), 700)
  }
  useEffect(() => () => window.clearTimeout(noteTimer.current), [])

  if (!articleId) return <p className="adm-muted">Salve o rascunho para adicionar livros à bibliografia recomendada deste artigo.</p>
  if (status === 'loading') return <p className="adm-muted"><Loader2 size={14} className="spin" aria-hidden="true" /> Carregando referências…</p>
  return (
    <div className="adm-refs">
      <div className="adm-refs-status" role="status" aria-live="polite">
        {status === 'saving' && <><Loader2 size={13} className="spin" aria-hidden="true" /> Salvando…</>}
        {status === 'saved' && <><Check size={13} aria-hidden="true" /> Referências salvas</>}
        {status === 'error' && 'Falha ao salvar as referências.'}
      </div>
      {rows.length === 0 && !adding && <p className="adm-muted">Nenhum livro associado. Use “Adicionar referência” para pesquisar no cadastro da Bibliografia.</p>}
      {rows.length > 0 && <ol className="adm-refs-list">{rows.map((row, index) => (
        <li key={row.book.id} className={row.book.active ? '' : 'is-inactive'}>
          {row.book.cover?.url ? <img src={row.book.cover.url} alt="" /> : <span className="adm-refs-noimg"><BookOpen size={15} aria-hidden="true" /></span>}
          <div className="adm-refs-info">
            <b>{row.book.title}</b>
            <small>{row.book.author}{row.book.active ? '' : ' · inativo (não aparece no site)'}</small>
            <input aria-label={`Nota sobre ${row.book.title}`} placeholder="Nota opcional: referência principal, obra introdutória…" value={row.note} maxLength={80} disabled={!canWrite} onChange={event => setNote(index, event.target.value)} />
          </div>
          {canWrite && <div className="adm-refs-actions">
            <button type="button" className="adm-icon-btn" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Subir ${row.book.title}`} title="Subir"><ArrowUp size={15} /></button>
            <button type="button" className="adm-icon-btn" disabled={index === rows.length - 1} onClick={() => move(index, 1)} aria-label={`Descer ${row.book.title}`} title="Descer"><ArrowDown size={15} /></button>
            <button type="button" className="adm-icon-btn adm-danger" onClick={() => remove(index)} aria-label={`Remover ${row.book.title} das referências`} title="Remover"><Trash2 size={15} /></button>
          </div>}
        </li>))}</ol>}
      {canWrite && (adding
        ? <BookSearch exclude={rows.map(row => row.book.id)} onPick={add} onClose={() => setAdding(false)} canCreateBooks={canCreateBooks} />
        : <button type="button" className="adm-btn adm-btn-ghost adm-refs-add" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> Adicionar referência</button>)}
      {pending && <ConfirmDialog title="Atualizar bibliografia pública" confirmLabel="Atualizar artigo publicado" onConfirm={() => { confirmed.current = true; const next = pending; setPending(null); persist(next, { confirm: true }) }} onCancel={() => { setPending(null); api.get(`/articles/${articleId}/books/`).then(setRows).catch(() => {}) }}>Este artigo está <b>publicado</b>. As alterações na bibliografia recomendada ficam visíveis imediatamente para os leitores. As próximas alterações desta sessão serão salvas sem perguntar de novo.</ConfirmDialog>}
    </div>
  )
}

function putBooks(articleId, rows, confirmPublic) {
  return request(`/articles/${articleId}/books/`, { method: 'PUT', body: { items: rows.map(row => ({ book: row.book.id, note: row.note || '' })) }, confirmPublic })
}

/** Campo de busca com lista de resultados (setas ↑ ↓, Enter seleciona, Esc fecha). */
function BookSearch({ exclude, onPick, onClose, canCreateBooks }) {
  const listId = useId()
  const [term, setTerm] = useState('')
  const [state, setState] = useState({ status: 'idle', rows: [] })
  const [cursor, setCursor] = useState(0)
  useEffect(() => {
    let active = true
    setState(current => ({ ...current, status: 'loading' }))
    const timer = window.setTimeout(() => {
      api.get(`/books/lookup/?q=${encodeURIComponent(term.trim())}`).then(rows => { if (active) { setState({ status: 'ready', rows }); setCursor(0) } }).catch(() => active && setState({ status: 'error', rows: [] }))
    }, term ? 250 : 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [term])
  const options = state.rows
  const pick = book => { if (!exclude.includes(book.id)) { onPick(book); setTerm('') } }
  const onKeyDown = event => {
    if (event.key === 'Escape') { event.preventDefault(); onClose() }
    if (event.key === 'ArrowDown') { event.preventDefault(); setCursor(c => Math.min(c + 1, options.length - 1)) }
    if (event.key === 'ArrowUp') { event.preventDefault(); setCursor(c => Math.max(c - 1, 0)) }
    if (event.key === 'Enter' && options[cursor]) { event.preventDefault(); pick(options[cursor]) }
  }
  return (
    <div className="adm-refs-search">
      <div className="adm-search"><Search size={16} aria-hidden="true" />
        <input autoFocus role="combobox" aria-expanded="true" aria-controls={listId} aria-activedescendant={options[cursor] ? `${listId}-${options[cursor].id}` : undefined} aria-label="Pesquisar livro por título ou autor" placeholder="Pesquisar por título ou autor…" value={term} onChange={event => setTerm(event.target.value)} onKeyDown={onKeyDown} />
        <button type="button" className="adm-clear" aria-label="Fechar pesquisa" onClick={onClose}><X size={15} /></button>
      </div>
      <ul id={listId} role="listbox" className="adm-refs-results" aria-label="Livros encontrados">
        {state.status === 'loading' && !options.length && <li className="adm-refs-hint"><Loader2 size={14} className="spin" aria-hidden="true" /> Pesquisando…</li>}
        {state.status === 'error' && <li className="adm-refs-hint">Não foi possível pesquisar agora.</li>}
        {state.status === 'ready' && !options.length && <li className="adm-refs-hint">Nenhum livro encontrado{term ? ` para “${term}”` : ''}.{canCreateBooks && <> <a href="/painel-admin/bibliografia?novo=1" target="_blank" rel="noopener noreferrer">Cadastrar novo livro</a></>}</li>}
        {options.map((book, index) => {
          const added = exclude.includes(book.id)
          return (
            <li key={book.id} id={`${listId}-${book.id}`} role="option" aria-selected={index === cursor} aria-disabled={added || undefined} className={`${index === cursor ? 'is-active' : ''}${added ? ' is-added' : ''}`} onMouseEnter={() => setCursor(index)} onMouseDown={event => { event.preventDefault(); pick(book) }}>
              {book.cover?.url ? <img src={book.cover.url} alt="" /> : <span className="adm-refs-noimg"><BookOpen size={14} aria-hidden="true" /></span>}
              <span><b>{book.title}</b><small>{book.author}{book.year ? ` · ${book.year}` : ''}{book.active ? '' : ' · inativo'}</small></span>
              <em>{added ? 'Já adicionado' : 'Adicionar'}</em>
            </li>
          )
        })}
      </ul>
      {canCreateBooks && options.length > 0 && <a className="adm-refs-new" href="/painel-admin/bibliografia?novo=1" target="_blank" rel="noopener noreferrer"><Plus size={14} aria-hidden="true" /> Cadastrar novo livro</a>}
    </div>
  )
}
