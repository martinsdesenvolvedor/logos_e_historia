import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, ImageIcon, Loader2, Plus, Search, Trash2, X } from 'lucide-react'
import { api, request } from './adminApi'
import { ConfirmDialog, useToast } from './ui'

/**
 * Relações de um conteúdo (padrão aprovado na Bibliografia): “+ Adicionar” → pesquisa sem acentos no banco → seleção.
 * Genérico: serve artigos, temas, personagens, livros e fontes acadêmicas de qualquer módulo da Enciclopédia.
 * Cada alteração grava a lista inteira, na ordem exibida (PUT). Em registro publicado, a 1ª alteração da sessão pede
 * confirmação. Sem limite fixo de itens; duplicidade e autorrelação são recusadas também no servidor.
 *
 * props: path (ex.: /people/3/relations/people/), lookup (articles|themes|people|books|references), excludeId (o próprio
 * registro, quando a relação é do mesmo tipo), extras: [{ key, label, type: 'select'|'text', options, maxLength }].
 * unique: cada destino aparece uma vez (padrão: sim, salvo quando há um extra de seleção que distingue os usos, como o tipo de fonte).
 */
export function RelationsEditor({ path, lookup, published, canWrite, excludeId, extras = [], unique, addLabel = 'Adicionar', emptyText, createHref, noteLabel = 'Nota opcional', confirmedRef }) {
  const toast = useToast()
  const [rows, setRows] = useState([])
  const [status, setStatus] = useState('loading')
  const [adding, setAdding] = useState(false)
  const [pending, setPending] = useState(null)
  const localConfirmed = useRef(false)
  const confirmed = confirmedRef || localConfirmed // confirmação compartilhada entre os blocos do mesmo registro
  const noteTimer = useRef(0)

  const reload = useCallback(() => api.get(path).then(data => { setRows(data); setStatus('ready') }).catch(() => setStatus('error')), [path])
  useEffect(() => { if (!path) { setStatus('ready'); return } setStatus('loading'); reload() }, [path, reload])

  const persist = useCallback(async (next, confirmPublic = confirmed.current) => {
    setStatus('saving')
    try {
      const body = { items: next.map(row => ({ target: row.target.id, note: row.note || '', ...Object.fromEntries(extras.map(e => [e.key, row[e.key] ?? ''])) })) }
      setRows(await request(path, { method: 'PUT', body, confirmPublic }))
      setStatus('saved')
    } catch (error) {
      if (error.code === 'confirmation_required') { setPending(next); setStatus('ready'); return }
      toast(error.message, 'error'); setStatus('error'); reload()
    }
  }, [path, extras, toast, reload, confirmed])

  const apply = next => { setRows(next); if (published && !confirmed.current) { setPending(next); return } persist(next) }
  const single = unique ?? !extras.some(e => e.options)
  const add = item => {
    const defaults = Object.fromEntries(extras.map(e => [e.key, e.options ? e.options[0].value : '']))
    const row = { target: item, note: '', ...defaults }
    if (rows.some(r => r.target.id === item.id && (single || extras.every(e => !e.options || r[e.key] === row[e.key])))) return
    apply([...rows, row]); toast(`“${item.title}” adicionado.`)
  }
  const remove = index => apply(rows.filter((_, i) => i !== index))
  const move = (index, delta) => { const next = [...rows]; const [item] = next.splice(index, 1); next.splice(index + delta, 0, item); apply(next) }
  const setField = (index, key, value, delay = 700) => {
    const next = rows.map((row, i) => (i === index ? { ...row, [key]: value } : row))
    setRows(next)
    window.clearTimeout(noteTimer.current)
    noteTimer.current = window.setTimeout(() => apply(next), delay)
  }
  useEffect(() => () => window.clearTimeout(noteTimer.current), [])

  if (!path) return <p className="adm-muted">Salve o rascunho para adicionar relações.</p>
  if (status === 'loading') return <p className="adm-muted"><Loader2 size={14} className="spin" aria-hidden="true" /> Carregando…</p>
  return (
    <div className="adm-refs">
      <div className="adm-refs-status" role="status" aria-live="polite">
        {status === 'saving' && <><Loader2 size={13} className="spin" aria-hidden="true" /> Salvando…</>}
        {status === 'saved' && <><Check size={13} aria-hidden="true" /> Salvo</>}
        {status === 'error' && 'Falha ao salvar.'}
      </div>
      {rows.length === 0 && !adding && <p className="adm-muted">{emptyText || 'Nenhum item associado.'}</p>}
      {rows.length > 0 && <ol className="adm-refs-list">{rows.map((row, index) => (
        <li key={`${row.target.id}-${extras.map(e => row[e.key]).join('-')}`} className={row.target.public ? '' : 'is-inactive'}>
          {row.target.image ? <img src={row.target.image} alt="" /> : <span className="adm-refs-noimg"><ImageIcon size={15} aria-hidden="true" /></span>}
          <div className="adm-refs-info">
            <b>{row.target.title}</b>
            <small>{row.target.subtitle}{row.target.public ? '' : ' · não publicado (não aparece no site)'}</small>
            <div className="adm-refs-fields">
              {extras.map(extra => extra.type === 'select'
                ? <select key={extra.key} aria-label={`${extra.label}: ${row.target.title}`} value={row[extra.key]} disabled={!canWrite} onChange={event => setField(index, extra.key, event.target.value, 0)}>{extra.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                : <input key={extra.key} aria-label={`${extra.label}: ${row.target.title}`} placeholder={extra.label} value={row[extra.key] || ''} maxLength={extra.maxLength || 120} disabled={!canWrite} onChange={event => setField(index, extra.key, event.target.value)} />)}
              <input aria-label={`${noteLabel}: ${row.target.title}`} placeholder={noteLabel} value={row.note || ''} maxLength={120} disabled={!canWrite} onChange={event => setField(index, 'note', event.target.value)} />
            </div>
          </div>
          {canWrite && <div className="adm-refs-actions">
            <button type="button" className="adm-icon-btn" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Subir ${row.target.title}`} title="Subir"><ArrowUp size={15} /></button>
            <button type="button" className="adm-icon-btn" disabled={index === rows.length - 1} onClick={() => move(index, 1)} aria-label={`Descer ${row.target.title}`} title="Descer"><ArrowDown size={15} /></button>
            <button type="button" className="adm-icon-btn adm-danger" onClick={() => remove(index)} aria-label={`Remover ${row.target.title}`} title="Remover"><Trash2 size={15} /></button>
          </div>}
        </li>))}</ol>}
      {canWrite && (adding
        ? <LookupSearch kind={lookup} exclude={[...(single ? rows.map(r => r.target.id) : []), excludeId].filter(Boolean)} onPick={add} onClose={() => setAdding(false)} createHref={createHref} />
        : <button type="button" className="adm-btn adm-btn-ghost adm-refs-add" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" /> {addLabel}</button>)}
      {pending && <ConfirmDialog title="Atualizar conteúdo publicado" confirmLabel="Atualizar" onConfirm={() => { confirmed.current = true; const next = pending; setPending(null); persist(next, true) }} onCancel={() => { setPending(null); reload() }}>Este registro está <b>publicado</b>. As alterações nas relações ficam visíveis imediatamente. As próximas alterações desta sessão serão salvas sem perguntar de novo.</ConfirmDialog>}
    </div>
  )
}

/** Pesquisa com lista de resultados (setas ↑ ↓, Enter seleciona, Esc fecha), miniatura e identificação. */
/** Pesquisa do “+ Adicionar” (também usada pela Linha do tempo: query extra e estado por item). */
export function LookupSearch({ kind, exclude = [], onPick, onClose, createHref, query = '', itemState }) {
  const listId = useId()
  const [term, setTerm] = useState('')
  const [state, setState] = useState({ status: 'idle', rows: [] })
  const [cursor, setCursor] = useState(0)
  useEffect(() => {
    let active = true
    setState(current => ({ ...current, status: 'loading' }))
    const timer = window.setTimeout(() => {
      api.get(`/lookup/${kind}/?q=${encodeURIComponent(term.trim())}${query}`).then(rows => { if (active) { setState({ status: 'ready', rows }); setCursor(0) } }).catch(() => active && setState({ status: 'error', rows: [] }))
    }, term ? 300 : 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [term, kind, query])
  const options = state.rows
  const stateOf = item => (itemState ? itemState(item) : exclude.includes(item.id) ? { disabled: true, label: 'Já adicionado' } : { disabled: false, label: 'Adicionar' })
  const pick = item => { if (!stateOf(item).disabled) { onPick(item); setTerm('') } }
  const onKeyDown = event => {
    if (event.key === 'Escape') { event.preventDefault(); onClose() }
    if (event.key === 'ArrowDown') { event.preventDefault(); setCursor(c => Math.min(c + 1, options.length - 1)) }
    if (event.key === 'ArrowUp') { event.preventDefault(); setCursor(c => Math.max(c - 1, 0)) }
    if (event.key === 'Enter' && options[cursor]) { event.preventDefault(); pick(options[cursor]) }
  }
  return (
    <div className="adm-refs-search">
      <div className="adm-search"><Search size={16} aria-hidden="true" />
        <input autoFocus role="combobox" aria-expanded="true" aria-controls={listId} aria-activedescendant={options[cursor] ? `${listId}-${options[cursor].id}` : undefined} aria-label="Pesquisar" placeholder="Pesquisar…" value={term} onChange={event => setTerm(event.target.value)} onKeyDown={onKeyDown} />
        <button type="button" className="adm-clear" aria-label="Fechar pesquisa" onClick={onClose}><X size={15} /></button>
      </div>
      <ul id={listId} role="listbox" className="adm-refs-results" aria-label="Resultados">
        {state.status === 'loading' && !options.length && <li className="adm-refs-hint"><Loader2 size={14} className="spin" aria-hidden="true" /> Pesquisando…</li>}
        {state.status === 'error' && <li className="adm-refs-hint">Não foi possível pesquisar agora.</li>}
        {state.status === 'ready' && !options.length && <li className="adm-refs-hint">Nada encontrado{term ? ` para “${term}”` : ''}.{createHref && <> <a href={createHref} target="_blank" rel="noopener noreferrer">Cadastrar</a></>}</li>}
        {options.map((item, index) => {
          const { disabled: added, label } = stateOf(item)
          return (
            <li key={item.id} id={`${listId}-${item.id}`} role="option" aria-selected={index === cursor} aria-disabled={added || undefined} className={`${index === cursor ? 'is-active' : ''}${added ? ' is-added' : ''}`} onMouseEnter={() => setCursor(index)} onMouseDown={event => { event.preventDefault(); pick(item) }}>
              {item.image ? <img src={item.image} alt="" /> : <span className="adm-refs-noimg"><ImageIcon size={14} aria-hidden="true" /></span>}
              <span><b>{item.title}</b><small>{item.subtitle}{item.public ? '' : ' · não publicado'}</small></span>
              <em>{label}</em>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
