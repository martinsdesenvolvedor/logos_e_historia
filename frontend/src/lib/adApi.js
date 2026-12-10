import { deviceFor } from './adPolicy.js'

/**
 * Chamadas de publicidade do site. Sem cookies nem identificador de leitor: a "semente de navegação" (`nav`) é um valor aleatório
 * mantido só em memória e renovado a cada página visitada; com ela o servidor escolhe a mesma peça enquanto a página existir
 * (remontagens, StrictMode, redimensionamento) e a contagem de impressões não se duplica.
 */
const state = { path: '', id: '' }
const randomId = () => {
  const bytes = new Uint8Array(12)
  ;(globalThis.crypto || window.crypto).getRandomValues(bytes)
  return [...bytes].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 24)
}

export function navId(path = typeof location === 'undefined' ? '' : location.pathname) {
  if (state.path !== path) { state.path = path; state.id = randomId() }
  return state.id
}

export const clientDevice = () => deviceFor(typeof document === 'undefined' ? 1280 : document.documentElement.clientWidth || window.innerWidth)

/** URL da lista de posições de uma página, já com dispositivo e semente de navegação. */
export const adsUrl = page => `/ads/?pagina=${page}&dispositivo=${clientDevice()}&nav=${navId()}`

// Impressão visível (critério próprio do portal): ≥ 50 % da área visível por 1 s contínuo com a aba em primeiro plano.
export const VISIBLE_RATIO = 0.5
export const VISIBLE_MS = 1000
const sent = new Set()

export function reportImpression(token) {
  if (!token || sent.has(token)) return
  sent.add(token)
  try {
    fetch('/api/ads/impression/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, device: clientDevice() }), keepalive: true, credentials: 'omit' }).catch(() => {})
  } catch { /* métrica nunca interfere na leitura */ }
}

/** Observa o elemento e chama `onVisible` uma única vez quando o critério é atendido. Retorna a função de limpeza. */
export function watchVisibility(element, onVisible, { ratio = VISIBLE_RATIO, ms = VISIBLE_MS } = {}) {
  if (!element || typeof IntersectionObserver === 'undefined') return () => {}
  let timer = 0
  let visible = false
  const stop = () => { clearTimeout(timer); timer = 0 }
  const evaluate = () => {
    stop()
    if (visible && document.visibilityState === 'visible') timer = window.setTimeout(() => { stop(); observer.disconnect(); document.removeEventListener('visibilitychange', evaluate); onVisible() }, ms)
  }
  const observer = new IntersectionObserver(entries => { visible = entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= ratio); evaluate() }, { threshold: [0, ratio, 1] })
  observer.observe(element)
  document.addEventListener('visibilitychange', evaluate)
  return () => { stop(); observer.disconnect(); document.removeEventListener('visibilitychange', evaluate) }
}
