const API = import.meta.env.VITE_API_URL || '/api'
/* A credencial da sessão fica em cookie HttpOnly, invisível ao JavaScript. Aqui só há um marcador NÃO secreto
 * (id público da sessão deste navegador), para a interface saber se há sessão e perceber mudanças entre abas. */
export const SESSION_KEY = 'logos-session'
export const SESSION_LOST = 'logos:session-lost'
export const sessionMarker = { get: () => localStorage.getItem(SESSION_KEY), set: id => localStorage.setItem(SESSION_KEY, id), clear: () => localStorage.removeItem(SESSION_KEY) }
/** Remove o antigo token compartilhado (não é mais aceito). Devolve true se este navegador tinha um. */
export function discardLegacyToken() { const had = localStorage.getItem('logos-auth-token') !== null; localStorage.removeItem('logos-auth-token'); return had }
/** Cabeçalho CSRF das requisições que alteram dados. */
export function csrfHeader(method = 'GET') {
  if (/^(GET|HEAD|OPTIONS)$/i.test(method)) return {}
  const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/)
  return match ? { 'X-CSRFToken': decodeURIComponent(match[1]) } : {}
}

const fieldLabels = { name: 'Nome', email: 'E-mail', password: 'Senha', content: 'Comentário', privacy_consent: 'Privacidade', non_field_errors: '' }
function friendlyError(data, status) {
  if (status === 403 && String(data?.detail || '').startsWith('CSRF')) return 'Não foi possível validar sua sessão. Atualize a página e tente novamente.'
  if (data?.detail) return data.detail
  const messages = Object.entries(data || {}).flatMap(([field, errors]) => {
    const values = Array.isArray(errors) ? errors : [errors]
    return values.filter(Boolean).map(message => `${fieldLabels[field] ? `${fieldLabels[field]}: ` : ''}${message}`)
  })
  if (messages.length) return messages.join(' ')
  if (status === 429) return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.'
  if (status >= 500) return 'O serviço está temporariamente indisponível. Tente novamente em alguns instantes.'
  return 'Não foi possível concluir a solicitação. Revise os dados e tente novamente.'
}
/** Requisições em andamento: a transição entre páginas espera os dados da página nova antes de revelá-la. */
let inFlight = 0
export const requestsInFlight = () => inFlight
async function request(path, options = {}) {
  inFlight += 1
  try { return await send(path, options) } finally { inFlight -= 1 }
}
async function send(path, options) {
  const marker = sessionMarker.get()
  const response = await fetch(`${API}${path}`, { ...options, credentials: 'same-origin', headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...csrfHeader(options.method), ...options.headers } })
  const data = response.status === 204 ? null : await response.json().catch(() => ({}))
  // 401 com sessão marcada = o servidor não a reconhece mais (expirou ou foi revogada). 403 é autorização e não entra aqui.
  // Se o marcador mudou (novo login em outra aba), a resposta antiga não derruba a sessão nova.
  if (response.status === 401 && marker && !path.startsWith('/auth/') && sessionMarker.get() === marker) { sessionMarker.clear(); window.dispatchEvent(new Event(SESSION_LOST)) }
  if (!response.ok) { const error = new Error(friendlyError(data, response.status)); error.userMessage = error.message; error.status = response.status; error.data = data; throw error }
  return data
}
export const get = path => request(path)
export const post = (path, data = {}, headers) => request(path, { method: 'POST', body: JSON.stringify(data), headers })
export const del = path => request(path, { method: 'DELETE' })
