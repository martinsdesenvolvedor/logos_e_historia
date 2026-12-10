/* Google Analytics 4 pela tag do Google, em Consent Mode BÁSICO: nada é carregado nem enviado antes do consentimento.
 * 'live' (somente https://www.logosehistoria.com.br com VITE_ANALYTICS_ENABLED=true) carrega uma única tag;
 * 'simulation' (ensaio) não contata o Google: registra os eventos no console e em window.__logosAnalytics. */
import { cleanParams, collectionMode, cookieRemovals, publicPage, safeLocation, safeReferrer, safeTitle } from './analyticsRules'
import { CONSENT_CHANGED, CONSENT_KEY, getConsent } from './consent'

const MEASUREMENT_ID = import.meta.env.VITE_GA_MEASUREMENT_ID || ''
const TAG_ID = import.meta.env.VITE_GOOGLE_TAG_ID || ''
const DISABLE_FLAG = `ga-disable-${MEASUREMENT_ID}` // opt-out oficial do Google: com true a tag não envia nada

export const analyticsMode = collectionMode({
  enabled: import.meta.env.VITE_ANALYTICS_ENABLED === 'true' && Boolean(MEASUREMENT_ID && TAG_ID),
  simulate: import.meta.env.VITE_ANALYTICS_SIMULATE === 'true',
  protocol: window.location.protocol, hostname: window.location.hostname, webdriver: window.navigator.webdriver,
})

let loaded = false
let lastPath = ''
let lastLocation = ''
const context = new Map() // dados editoriais da página (artigo, categoria, tema)

const allowedHere = () => analyticsMode !== 'off' && Boolean(getConsent()?.analytics) && Boolean(publicPage(window.location.pathname))
const current = () => ({
  page_location: safeLocation(window.location.origin, window.location.pathname, window.location.search),
  page_title: safeTitle(window.location.pathname, document.title),
})
function gtag() { window.dataLayer.push(arguments) } // eslint-disable-line prefer-rest-params
const guard = () => { if (analyticsMode === 'live') window[DISABLE_FLAG] = !allowedHere() }

function load() {
  if (loaded) return
  loaded = true
  window.dataLayer = window.dataLayer || []
  gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' })
  gtag('consent', 'update', { analytics_storage: 'granted' })
  gtag('set', 'ads_data_redaction', true)
  gtag('js', new Date())
  const page = { ...current(), page_referrer: safeReferrer(document.referrer, window.location.origin) }
  gtag('set', page)
  gtag('config', MEASUREMENT_ID, { ...page, send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false })
  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(TAG_ID)}`
  document.head.appendChild(script)
}

export function track(name, params = {}) {
  if (!allowedHere()) return false
  const clean = cleanParams(name, params)
  if (!clean) return false
  if (analyticsMode === 'simulation') {
    (window.__logosAnalytics ||= []).push({ event: name, ...clean })
    console.info('[analytics: simulação, nada é enviado]', name, clean)
    return true
  }
  load()
  guard()
  gtag('set', current())
  gtag('event', name, { ...current(), ...clean, send_to: MEASUREMENT_ID })
  return true
}

export const setPageContext = (pathname, data) => context.set(pathname, data)
export const leftPage = () => { lastPath = '' }

/** Um page_view por navegação: o mesmo caminho em sequência (filtros, âncoras, modais) não conta de novo. */
export function pageView() {
  const { pathname, origin } = window.location
  if (!allowedHere() || pathname === lastPath) return
  const here = current()
  const sent = track('page_view', {
    ...here, page_referrer: lastLocation || safeReferrer(document.referrer, origin),
    content_group: publicPage(pathname).module, ...context.get(pathname),
  })
  if (sent) { lastPath = pathname; lastLocation = here.page_location }
}

function onConsentChange() {
  if (getConsent()?.analytics) {
    if (loaded) gtag('consent', 'update', { analytics_storage: 'granted' })
    guard()
    return
  }
  lastPath = ''
  lastLocation = ''
  if (analyticsMode === 'simulation') console.info('[analytics: simulação] consentimento analítico ausente: coleta interrompida')
  if (analyticsMode !== 'live') return // fora da produção não há cookies do Analytics nossos (localhost é compartilhado)
  window[DISABLE_FLAG] = true
  if (loaded) gtag('consent', 'update', { analytics_storage: 'denied' })
  cookieRemovals(document.cookie, window.location.hostname).forEach(instruction => { document.cookie = instruction })
  if (loaded) window.location.reload() // descarta a tag da memória; sem consentimento ela não volta a ser carregada
}

window.addEventListener(CONSENT_CHANGED, onConsentChange)
window.addEventListener('storage', event => { if (event.key === CONSENT_KEY) window.dispatchEvent(new Event(CONSENT_CHANGED)) })

if (analyticsMode === 'live') {
  // Antes da tag existir: ao ir para uma área privada, o envio é desligado ANTES de o endereço mudar.
  for (const method of ['pushState', 'replaceState']) {
    const original = window.history[method]
    window.history[method] = function (state, unused, url) {
      if (url !== undefined && url !== null && !publicPage(new URL(url, window.location.href).pathname)) window[DISABLE_FLAG] = true
      const result = original.call(this, state, unused, url)
      guard()
      return result
    }
  }
  window.addEventListener('popstate', guard, true)
  guard()
}
