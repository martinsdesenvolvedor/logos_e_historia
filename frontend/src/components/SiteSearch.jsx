import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Search, X } from 'lucide-react'
import { useDebounced } from '../hooks/useDebounced'
import { useResource } from '../hooks/useResource'
import { QUERY_MAX, SUGGEST_MIN, searchPageHref, suggestPath } from '../lib/search'

/**
 * Campo de pesquisa com sugestões (combobox ARIA 1.2): digitar mostra sugestões do mecanismo unificado (após 600 ms),
 * setas percorrem, Enter abre a sugestão escolhida ou a página /pesquisa, Esc fecha.
 * Usado no painel da navegação (desktop) e no menu mobile.
 */
export function SearchCombobox({ onDone, autoFocus = false, placeholder = 'Pesquisar no portal…', className = '', inputId }) {
  const navigate = useNavigate()
  const uid = useId().replace(/:/g, '')
  const id = inputId || `site-q-${uid}`
  const listId = `${id}-list`
  const [term, setTerm] = useState('')
  const [active, setActive] = useState(-1)
  const [dismissed, setDismissed] = useState(false)
  const inputRef = useRef(null)
  const debounced = useDebounced(term)
  const path = suggestPath(debounced)
  const res = useResource(path, { keepPrevious: true })
  const items = path && Array.isArray(res.data?.results) ? res.data.results : []
  const trimmed = term.trim()
  const open = !dismissed && trimmed.length >= SUGGEST_MIN && Boolean(path)
  const options = open ? [...items, { all: true, title: `Ver todos os resultados para “${trimmed}”`, url: searchPageHref(trimmed) }] : []

  useEffect(() => { if (autoFocus) inputRef.current?.focus() }, [autoFocus])
  useEffect(() => setActive(-1), [debounced])

  const go = url => { setTerm(''); setDismissed(true); onDone?.(); navigate(url) }
  const onKeyDown = event => {
    if (event.key === 'ArrowDown' && options.length) { event.preventDefault(); setDismissed(false); setActive(i => (i + 1) % options.length) }
    else if (event.key === 'ArrowUp' && options.length) { event.preventDefault(); setActive(i => (i <= 0 ? options.length - 1 : i - 1)) }
    else if (event.key === 'Escape') {
      if (open && trimmed) { event.preventDefault(); event.stopPropagation(); setDismissed(true); setActive(-1) }
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (active >= 0 && options[active]) go(options[active].url)
      else go(searchPageHref(trimmed))
    }
  }

  return (
    <div className={`site-search ${className}`}>
      <form role="search" onSubmit={event => { event.preventDefault(); go(searchPageHref(trimmed)) }}>
        <Search size={17} aria-hidden="true" />
        <label className="sr-only" htmlFor={id}>Pesquisar no portal</label>
        <input ref={inputRef} id={id} type="search" role="combobox" autoComplete="off" enterKeyHint="search" maxLength={QUERY_MAX} placeholder={placeholder}
          aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          value={term} onChange={event => { setTerm(event.target.value); setDismissed(false) }} onKeyDown={onKeyDown} />
        {term && <button type="button" className="site-search-clear" aria-label="Limpar pesquisa" onClick={() => { setTerm(''); inputRef.current?.focus() }}><X size={15} /></button>}
      </form>
      <ul id={listId} role="listbox" aria-label="Sugestões de pesquisa" className="site-search-list" hidden={!open}>
        {open && res.status === 'loading' && !items.length && <li className="site-search-note" role="presentation">Buscando sugestões…</li>}
        {open && res.status === 'success' && !items.length && <li className="site-search-note" role="presentation">Nenhuma sugestão. Pressione Enter para pesquisar em todo o portal.</li>}
        {options.map((option, index) => (
          <li key={option.all ? 'all' : `${option.kind}-${option.url}-${index}`} id={`${listId}-${index}`} role="option" aria-selected={index === active}
            className={`${option.all ? 'is-all' : ''}${index === active ? ' is-active' : ''}`}
            onMouseDown={event => event.preventDefault()} onClick={() => go(option.url)} onMouseEnter={() => setActive(index)}>
            {option.all
              ? <><span>{option.title}</span><ArrowRight size={15} aria-hidden="true" /></>
              : <><small>{option.kind_label}</small><b>{option.title}</b>{option.subtitle && <em>{option.subtitle}</em>}</>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Botão “Pesquisar” da navegação: abre um painel com o campo e as sugestões (o desenho da navbar não muda). */
export function NavSearch({ icon }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)
  const triggerRef = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const onDown = event => { if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false) }
    const onKey = event => { if (event.key === 'Escape') { setOpen(false); triggerRef.current?.focus() } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])
  return (
    <div className="nav-search" ref={wrapRef}>
      <button ref={triggerRef} type="button" className="nav-cta" aria-expanded={open} aria-controls="nav-search-panel" onClick={() => setOpen(value => !value)}>
        {icon}Pesquisar
      </button>
      {open && <div id="nav-search-panel" className="nav-search-panel" role="dialog" aria-label="Pesquisar no portal">
        <SearchCombobox autoFocus inputId="nav-q" onDone={() => setOpen(false)} />
        <p className="nav-search-hint">Enter abre todos os resultados · Esc fecha</p>
      </div>}
    </div>
  )
}
