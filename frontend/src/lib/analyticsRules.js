/* Regras de consentimento e privacidade das estatísticas. Funções puras (sem DOM), cobertas por tests/analytics.test.mjs.
 * Princípio: negar por padrão. Só rotas públicas conhecidas são medidas e só parâmetros listados saem do navegador. */
export const PRODUCTION_HOST = 'www.logosehistoria.com.br'
export const CONSENT_VERSION = 2
export const CONSENT_MAX_AGE = 365 * 24 * 3600 * 1000

/** Escolha salva ainda válida (versão atual e menos de 12 meses), ou null. */
export function parseConsent(raw, now = Date.now()) {
  try {
    const data = JSON.parse(raw)
    if (data?.version !== CONSENT_VERSION || typeof data.analytics !== 'boolean' || !(now - Date.parse(data.date) < CONSENT_MAX_AGE)) return null
    return { version: data.version, date: data.date, analytics: data.analytics }
  } catch { return null }
}

/** 'live' só no domínio oficial, com a coleta ligada no build e fora de automação; 'simulation' apenas registra no console. */
export function collectionMode({ enabled, simulate, protocol, hostname, webdriver }) {
  if (enabled && !webdriver && protocol === 'https:' && hostname === PRODUCTION_HOST) return 'live'
  if (simulate && hostname !== PRODUCTION_HOST) return 'simulation'
  return 'off'
}

const MODULES = {
  '': 'inicio', artigos: 'artigos', categorias: 'categorias', temas: 'temas', bibliografia: 'bibliografia',
  personagens: 'enciclopedia-personagens', eventos: 'enciclopedia-eventos', 'linha-do-tempo': 'enciclopedia-linha-do-tempo',
  glossario: 'enciclopedia-glossario', documentos: 'enciclopedia-documentos', pesquisa: 'pesquisa', contato: 'contato',
  sobre: 'institucional', autor: 'institucional', privacidade: 'institucional', termos: 'institucional', 'politica-editorial': 'institucional',
}

/** Rota pública conhecida ({ module, slug }) ou null: painel, conta, login, cadastro, ativação e desconhecidas ficam de fora. */
export function publicPage(pathname) {
  const match = /^\/([a-z0-9-]*)(?:\/([a-z0-9_-]{1,160}))?\/?$/i.exec(pathname || '')
  if (!match || !Object.prototype.hasOwnProperty.call(MODULES, match[1])) return null
  if (match[2] && !['artigos', 'personagens', 'eventos', 'glossario', 'documentos'].includes(match[1])) return null
  return { module: match[1] === 'artigos' && match[2] ? 'artigo' : MODULES[match[1]], slug: match[2] || '' }
}

export const articleSlug = pathname => { const page = publicPage(pathname); return page?.module === 'artigo' ? page.slug : '' }

const KEPT_PARAMS = ['categoria', 'tema', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_id']
const SAFE_VALUE = /^[a-z0-9][a-z0-9_.-]{0,59}$/i

/** Endereço sem termos de pesquisa, âncoras ou parâmetros fora da lista (e sem valores que pareçam dados pessoais). */
export function safeLocation(origin, pathname, search = '') {
  const input = new URLSearchParams(search)
  const kept = new URLSearchParams()
  KEPT_PARAMS.forEach(name => { const value = input.get(name); if (value && SAFE_VALUE.test(value) && !/\d{8,}/.test(value)) kept.set(name, value) })
  const query = kept.toString()
  return `${origin}${pathname}${query ? `?${query}` : ''}`
}

/** Origem do tráfego: de outro site vai só o domínio; interno, só o caminho público. */
export function safeReferrer(referrer, ownOrigin) {
  try {
    const url = new URL(referrer)
    if (!/^https?:$/.test(url.protocol)) return ''
    if (url.origin === ownOrigin) return publicPage(url.pathname) ? `${url.origin}${url.pathname}` : ''
    return `${url.origin}/`
  } catch { return '' }
}

export const safeTitle = (pathname, title) => pathname.startsWith('/pesquisa')
  ? 'Pesquisa no portal' // o título da pesquisa contém o termo digitado
  : String(title || '').replace(/\S+@\S+/g, '').slice(0, 150)

const EVENT_PARAMS = {
  page_view: ['page_location', 'page_referrer', 'page_title', 'content_group', 'article_slug', 'article_category', 'article_theme'],
  article_save: ['article_slug'],
  article_print: ['article_slug'],
  share: ['method', 'content_type', 'item_id'],
  affiliate_click: ['link_domain', 'item_id'],
  video_link_click: ['link_type', 'article_slug'],
  video_embed_interaction: ['video_id', 'article_slug'],
}

/** Só eventos e campos previstos; qualquer valor com "@" é descartado. */
export function cleanParams(name, params = {}) {
  const allowed = EVENT_PARAMS[name]
  if (!allowed) return null
  return Object.fromEntries(allowed.flatMap(key => {
    const value = params[key]
    if (value === undefined || value === null || value === '') return []
    const text = String(value).slice(0, 300)
    return text.includes('@') ? [] : [[key, text]]
  }))
}

/** Links externos medidos: livros na Amazon e vídeos no YouTube. */
export function outboundKind(href) {
  try {
    const url = new URL(href)
    if (/(^|\.)amazon\.[a-z.]{2,6}$/i.test(url.hostname) || url.hostname === 'amzn.to') return { kind: 'amazon', host: url.hostname }
    if (/(^|\.)youtube(-nocookie)?\.com$/i.test(url.hostname) || url.hostname === 'youtu.be') {
      return { kind: 'youtube', host: url.hostname, type: url.searchParams.has('list') ? 'playlist' : url.pathname.startsWith('/@') ? 'canal' : 'video' }
    }
    return null
  } catch { return null }
}

export const isAnalyticsCookie = name => name === '_ga' || name.startsWith('_ga_') || name === '_gid' || name.startsWith('_gat')

/** Instruções que expiram os cookies do Analytics no host e nos domínios acima dele. */
export function cookieRemovals(cookieHeader, hostname) {
  const names = String(cookieHeader || '').split(';').map(part => part.split('=')[0].trim()).filter(isAnalyticsCookie)
  const parts = hostname.split('.')
  const domains = ['', ...parts.slice(0, -1).map((_, index) => `; domain=.${parts.slice(index).join('.')}`)]
  return names.flatMap(name => domains.map(domain => `${name}=; Max-Age=0; path=/${domain}`))
}
