import { useCallback, useEffect, useState } from 'react'
import { get } from '../api'

/**
 * Carrega um recurso da API distinguindo três estados: 'loading', 'success' e 'error'.
 * A ausência de conteúdo (lista vazia) é um sucesso e deve ser tratada por quem consome.
 * Nunca substitui dados reais por conteúdo demonstrativo.
 */
export function useResource(path, { keepPrevious = false } = {}) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!path) return undefined // recurso ainda não disponível (ex.: aguardando autenticação)
    let active = true
    // keepPrevious: mantém os resultados anteriores visíveis (status 'refreshing') até a nova resposta; respostas obsoletas são descartadas.
    setState(current => (keepPrevious && current.data ? { ...current, status: 'refreshing', error: null } : { status: 'loading', data: null, error: null }))
    get(path)
      .then(data => { if (active) setState({ status: 'success', data, error: null }) })
      .catch(error => { if (active) setState({ status: 'error', data: null, error }) })
    return () => { active = false }
  }, [path, attempt])
  const retry = useCallback(() => setAttempt(value => value + 1), [])
  return { ...state, retry }
}
