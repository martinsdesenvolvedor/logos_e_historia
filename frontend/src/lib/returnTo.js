/* Destino de retorno após Entrar/Cadastro. Aceita somente caminhos internos do próprio site:
 * nada de //host, \host, esquemas (javascript:, http:), caracteres de controle, rotas de autenticação
 * (evita laços) nem o painel administrativo. Devolve caminho+busca+âncora ou null. */
const ORIGIN = typeof window === 'undefined' ? 'http://localhost' : window.location.origin
const BLOCKED = /^\/(entrar|cadastro|ativar|painel-admin)(\/|\?|#|$)/i
export function safeReturn(value) {
  if (typeof value !== 'string' || value.length > 2000 || !/^\/(?![/\\])/.test(value) || /[\u0000-\u001f\u007f\\]/.test(value)) return null
  try {
    const url = new URL(value, ORIGIN)
    if (url.origin !== ORIGIN) return null
    const path = url.pathname + url.search + url.hash
    return BLOCKED.test(path) ? null : path
  } catch { return null }
}
export const hereAsReturn = location => safeReturn(location.pathname + location.search + location.hash)
const KEY = 'logos-return-to'
export const returnStore = {
  set: value => { const safe = safeReturn(value); try { safe ? sessionStorage.setItem(KEY, safe) : sessionStorage.removeItem(KEY) } catch { /* indisponível */ } },
  take: () => { try { const v = safeReturn(sessionStorage.getItem(KEY)); sessionStorage.removeItem(KEY); return v } catch { return null } },
}
