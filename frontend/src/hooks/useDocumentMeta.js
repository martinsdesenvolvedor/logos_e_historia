import { useEffect } from 'react'
import { isProductionHost } from '../lib/seo'

const SITE_NAME = 'Logos & História'
const DEFAULT_IMAGE = '/banner.png'

function ensureMeta(attribute, key, content) {
  let element = document.head.querySelector(`meta[${attribute}="${key}"]`)
  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attribute, key)
    document.head.appendChild(element)
  }
  element.setAttribute('content', content)
}

/** `canonical` (opcional): endereço absoluto já validado (ex.: o oficial do artigo). Sem ele, vale o endereço desta página sem parâmetros. */
export function useDocumentMeta({ title, description, type = 'website', image = DEFAULT_IMAGE, schema, canonical: canonicalUrl }) {
  useEffect(() => {
    const fullTitle = title === SITE_NAME ? title : `${title} | ${SITE_NAME}`
    const canonical = canonicalUrl || `${window.location.origin}${window.location.pathname}`
    const absoluteImage = new URL(image || DEFAULT_IMAGE, window.location.origin).href

    document.title = fullTitle
    ensureMeta('name', 'description', description)
    ensureMeta('property', 'og:locale', 'pt_BR')
    ensureMeta('property', 'og:site_name', SITE_NAME)
    ensureMeta('property', 'og:title', fullTitle)
    ensureMeta('property', 'og:description', description)
    ensureMeta('property', 'og:type', type)
    ensureMeta('property', 'og:url', canonical)
    ensureMeta('property', 'og:image', absoluteImage)
    ensureMeta('name', 'twitter:card', 'summary_large_image')
    ensureMeta('name', 'twitter:title', fullTitle)
    ensureMeta('name', 'twitter:description', description)
    ensureMeta('name', 'twitter:image', absoluteImage)

    // ambientes locais e de ensaio nunca devem ser indexados; no domínio oficial a marca é removida (navegação SPA)
    const robots = document.head.querySelector('meta[name="robots"][data-managed]')
    if (isProductionHost(window.location.hostname)) robots?.remove()
    else { ensureMeta('name', 'robots', 'noindex,nofollow'); document.head.querySelector('meta[name="robots"]')?.setAttribute('data-managed', '') }

    let canonicalLink = document.head.querySelector('link[rel="canonical"]')
    if (!canonicalLink) {
      canonicalLink = document.createElement('link')
      canonicalLink.rel = 'canonical'
      document.head.appendChild(canonicalLink)
    }
    canonicalLink.href = canonical

    const scriptId = 'page-structured-data'
    document.getElementById(scriptId)?.remove()
    if (schema) {
      const script = document.createElement('script')
      script.id = scriptId
      script.type = 'application/ld+json'
      script.textContent = JSON.stringify(schema)
      document.head.appendChild(script)
    }
  }, [canonicalUrl, description, image, schema, title, type])
}
