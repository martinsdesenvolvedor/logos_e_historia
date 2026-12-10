import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { requestsInFlight } from '../api'
import { leftPage, pageView, track } from '../lib/analytics'
import { articleSlug, outboundKind, publicPage } from '../lib/analyticsRules'
import { CONSENT_CHANGED } from '../lib/consent'

/** Visitas e interações editoriais do site público. Só o caminho dispara visita: filtros, âncoras, modais e carrosséis não. */
export function AnalyticsTracker() {
  const { pathname } = useLocation()
  const [consent, setConsent] = useState(0)

  useEffect(() => {
    const changed = () => setConsent(value => value + 1)
    window.addEventListener(CONSENT_CHANGED, changed)
    return () => { window.removeEventListener(CONSENT_CHANGED, changed); leftPage() } // saiu do site público (painel)
  }, [])

  useEffect(() => {
    if (!publicPage(pathname)) { leftPage(); return undefined }
    // espera os dados e o título da página nova antes de contar a visita
    const started = performance.now()
    let stable = 0
    let timer = 0
    const check = () => {
      stable = requestsInFlight() > 0 || document.querySelector('main[aria-busy="true"]') ? 0 : stable + 1
      if (stable >= 2 || performance.now() - started > 5000) pageView()
      else timer = window.setTimeout(check, 250)
    }
    timer = window.setTimeout(check, 350)
    return () => window.clearTimeout(timer)
  }, [pathname, consent])

  useEffect(() => {
    const seenVideos = new Set()
    const onClick = event => {
      if (event.type === 'auxclick' && event.button !== 1) return
      const link = event.target.closest?.('a[href]')
      const out = link && outboundKind(link.href)
      if (!out) return
      if (out.kind === 'amazon') track('affiliate_click', { link_domain: out.host, item_id: link.dataset.book })
      else track('video_link_click', { link_type: out.type, article_slug: articleSlug(window.location.pathname) })
    }
    const onPrint = () => { const slug = articleSlug(window.location.pathname); if (slug) track('article_print', { article_slug: slug }) }
    // vídeo incorporado: o clique acontece dentro do quadro do YouTube; só registramos que houve interação (uma vez)
    const onBlur = () => window.setTimeout(() => {
      const frame = document.activeElement
      const id = frame?.tagName === 'IFRAME' && /youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,20})/.exec(frame.src)?.[1]
      const key = `${window.location.pathname}:${id}`
      if (id && !seenVideos.has(key) && track('video_embed_interaction', { video_id: id, article_slug: articleSlug(window.location.pathname) })) seenVideos.add(key)
    }, 0)
    document.addEventListener('click', onClick, true)
    document.addEventListener('auxclick', onClick, true)
    window.addEventListener('beforeprint', onPrint)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('auxclick', onClick, true)
      window.removeEventListener('beforeprint', onPrint)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  return null
}
