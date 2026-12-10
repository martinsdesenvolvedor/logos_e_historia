/* Escolha de cookies, guardada só neste navegador (com versão e data). */
import { CONSENT_VERSION, parseConsent } from './analyticsRules'

export const CONSENT_KEY = 'logos-consent'
export const CONSENT_CHANGED = 'logos:consent-changed'
export const OPEN_PREFERENCES = 'logos:open-cookie-preferences'

let memory = null // navegador sem armazenamento: a escolha vale até fechar a aba

export function getConsent() {
  try { return parseConsent(localStorage.getItem(CONSENT_KEY)) } catch { return memory }
}

export function saveConsent(analytics) {
  memory = { version: CONSENT_VERSION, date: new Date().toISOString(), analytics: Boolean(analytics), ads: false }
  try { localStorage.setItem(CONSENT_KEY, JSON.stringify(memory)) } catch { /* fica só em memória */ }
  window.dispatchEvent(new Event(CONSENT_CHANGED))
}

export const openCookiePreferences = () => window.dispatchEvent(new Event(OPEN_PREFERENCES))
