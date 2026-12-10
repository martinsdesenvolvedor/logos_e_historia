import { csrfHeader } from '../api'
import { createHandoff } from './sessionHandoff'

const API = '/api/admin'
const SESSION_KEY = 'logos-admin-session' // sessionStorage: por aba, nunca em URL

export const adminSession = {
  get: () => sessionStorage.getItem(SESSION_KEY),
  set: key => sessionStorage.setItem(SESSION_KEY, key),
  clear: () => sessionStorage.removeItem(SESSION_KEY),
}

/** Pede a chave a outra aba aberta do painel (aba nova nasce sem ela). */
export const requestAdminKeyFromOtherTab = createHandoff({ store: adminSession }).request

export const adminEvents = new EventTarget() // 'session-lost' quando a autorização expira, é revogada ou o token deixa de valer

export class AdminError extends Error {
  constructor(message, status, data) {
    super(message)
    this.status = status
    this.data = data || {}
    this.code = this.data.code || ''
  }
}

function messageFrom(data, status) {
  if (data?.detail) return data.detail
  const parts = Object.entries(data || {}).flatMap(([field, value]) => (Array.isArray(value) ? value : [value]).filter(v => typeof v === 'string').map(v => v))
  if (parts.length) return parts.join(' ')
  if (status === 429) return 'Muitas requisições. Aguarde um instante e tente novamente.'
  if (status >= 500) return 'O serviço está temporariamente indisponível. Tente novamente.'
  return 'Não foi possível concluir a operação.'
}

/** Opções: background (autosave: não conta como atividade), confirmPublic (confirma alteração pública), raw (devolve Blob). */
export async function request(path, { method = 'GET', body, form, background = false, confirmPublic = false, raw = false, signal } = {}) {
  const headers = { ...csrfHeader(method) }
  const session = adminSession.get()
  if (session) headers['X-Admin-Session'] = session
  if (background) headers['X-Client-Activity'] = 'background'
  if (confirmPublic) headers['X-Confirm-Public-Update'] = 'true'
  let payload
  if (form) payload = form
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  let response
  try {
    response = await fetch(`${API}${path}`, { method, headers, body: payload, signal, credentials: 'same-origin' })
  } catch (error) {
    if (error.name === 'AbortError') throw error
    throw new AdminError('Sem conexão com o servidor. Verifique sua internet e tente novamente.', 0, { code: 'network' })
  }
  if (raw && response.ok) return response.blob()
  const data = response.status === 204 ? null : await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new AdminError(messageFrom(data, response.status), response.status, data)
    if (response.status === 401) adminEvents.dispatchEvent(new CustomEvent('session-lost', { detail: error }))
    throw error
  }
  return data
}

export const api = {
  get: (path, options) => request(path, options),
  post: (path, body, options) => request(path, { method: 'POST', body: body ?? {}, ...options }),
  patch: (path, body, options) => request(path, { method: 'PATCH', body, ...options }),
  del: (path, options) => request(path, { method: 'DELETE', ...options }),
  upload: (path, form, options) => request(path, { method: 'POST', form, ...options }),
}

export function qs(params) {
  const search = new URLSearchParams()
  Object.entries(params || {}).forEach(([key, value]) => { if (value !== '' && value !== null && value !== undefined && value !== false) search.set(key, value) })
  const text = search.toString()
  return text ? `?${text}` : ''
}
