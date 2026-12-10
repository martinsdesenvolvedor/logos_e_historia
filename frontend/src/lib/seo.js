// Metadados de buscadores do artigo: valores manuais (quando preenchidos e válidos) ou automáticos. Funções puras.
import { PRODUCTION_HOST } from './analyticsRules.js'

export const OFFICIAL_ORIGIN = `https://${PRODUCTION_HOST}`
export const SEO_TITLE_MAX = 60
export const SEO_DESCRIPTION_MAX = 160

/** Endereço público oficial e definitivo de um artigo (domínio oficial, nunca localhost nem o ambiente de ensaio). */
export const articlePublicUrl = slug => (slug ? `${OFFICIAL_ORIGIN}/artigos/${encodeURIComponent(slug)}` : '')

export const isProductionHost = host => String(host || '').toLowerCase() === PRODUCTION_HOST

const plain = html => String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

/** Trecho em texto puro (sem marcação), cortado em palavra inteira. */
export function snippet(html, max = SEO_DESCRIPTION_MAX) {
  const text = plain(html)
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 40)).replace(/[\s,;:.\-–—]+$/, '')}…`
}

/** Só aceita endereço absoluto http(s); ignora valores inválidos. */
export function validCanonical(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  try { const url = new URL(text); return /^https?:$/.test(url.protocol) && url.hostname ? url.href : '' } catch { return '' }
}

/** Valores efetivamente usados na página: manual preenchido tem prioridade; vazio cai no automático. */
export function effectiveSeo({ title, excerpt, content, seo_title, seo_description, canonical_url, slug }) {
  const manualTitle = String(seo_title || '').trim()
  const manualDescription = String(seo_description || '').trim()
  const manualCanonical = validCanonical(canonical_url)
  const descriptionFallback = plain(excerpt) || snippet(content)
  return {
    title: manualTitle || String(title || '').trim(),
    description: manualDescription || descriptionFallback,
    canonical: manualCanonical || articlePublicUrl(slug),
    auto: { title: !manualTitle, description: !manualDescription, canonical: !manualCanonical, descriptionFromContent: !manualDescription && !plain(excerpt) && Boolean(descriptionFallback) },
  }
}
