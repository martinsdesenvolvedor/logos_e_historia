import { useEffect, useRef, useState } from 'react'

/** Espera padrão da pesquisa dinâmica em todo o sistema (site público e painel). */
export const SEARCH_DEBOUNCE_MS = 600

// Campos de pesquisa dinâmica: Enter aplica a pesquisa na hora, sem esperar o intervalo.
const SEARCH_FIELDS = '.adm-search input, .saved-search input, [data-instant-search]'

/**
 * Valor com espera após a última digitação.
 * - Enter num campo de pesquisa dinâmica aplica imediatamente.
 * - Limpar (valor vazio, ex.: botão X) aplica imediatamente.
 * O valor exibido no campo continua controlado pelo componente: foco e cursor não são afetados.
 */
export function useDebounced(value, delay = SEARCH_DEBOUNCE_MS) {
  const [debounced, setDebounced] = useState(value)
  const latest = useRef(value)
  latest.current = value
  useEffect(() => {
    if (value === '' || value === null || value === undefined) { setDebounced(value); return undefined }
    const timer = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(timer)
  }, [value, delay])
  useEffect(() => {
    const onKey = event => {
      if (event.key !== 'Enter' || !event.target?.matches?.(SEARCH_FIELDS)) return
      event.preventDefault()
      setDebounced(latest.current)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return debounced
}
