import { Pause, Play } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { reportImpression, watchVisibility } from '../lib/adApi'
import { deviceFor } from '../lib/adPolicy'
import { fitCount, nominalWidth } from '../lib/adLayout'
import { useAdsPreview } from '../hooks/useAdPlan'

const AUTO_STOP_MS = 20000 // animações de GIF/WebP param sozinhas (WCAG 2.2.2); o leitor pode reproduzir de novo
const linkProps = external => (external ? { target: '_blank', rel: 'sponsored noopener noreferrer' } : { rel: 'sponsored' })

/** Imagem da peça com as versões por dispositivo; peças animadas ganham a versão estática para movimento reduzido e para a pausa. */
function Picture({ sources, still, alt }) {
  const { desktop, tablet, mobile } = sources
  const pick = source => (still ? source.poster || source.url : source.srcset || source.url)
  const animated = !still && [desktop, tablet, mobile].some(source => source.animated)
  const staticOf = source => source.poster || source.srcset || source.url
  return (
    <picture>
      {animated && <source media="(prefers-reduced-motion: reduce) and (max-width: 600px)" srcSet={staticOf(mobile)} />}
      {animated && <source media="(prefers-reduced-motion: reduce) and (max-width: 1100px)" srcSet={staticOf(tablet)} />}
      {animated && <source media="(prefers-reduced-motion: reduce)" srcSet={staticOf(desktop)} />}
      <source media="(max-width: 600px)" srcSet={pick(mobile)} />
      <source media="(max-width: 1100px)" srcSet={pick(tablet)} />
      <img src={still ? desktop.poster || desktop.url : desktop.url} srcSet={still ? undefined : desktop.srcset || undefined} sizes={`min(100vw, ${desktop.width}px)`} width={desktop.width} height={desktop.height} alt={alt} loading="lazy" decoding="async" />
    </picture>
  )
}

/** Uma peça (banner + botão adicional opcional). Cada peça mede e reporta a PRÓPRIA impressão visível; o botão não é elemento aninhado no link do banner. */
function Piece({ creative, preview }) {
  const ref = useRef(null)
  const [paused, setPaused] = useState(false)
  const { desktop, tablet, mobile } = creative.sources
  const animated = [desktop, tablet, mobile].some(source => source.animated)
  const fx = creative.effect
  const cta = creative.cta
  useEffect(() => (preview ? undefined : watchVisibility(ref.current, () => reportImpression(creative.token))), [creative.token, preview])
  useEffect(() => {
    if (!animated || paused) return undefined
    const timer = setTimeout(() => setPaused(true), AUTO_STOP_MS)
    return () => clearTimeout(timer)
  }, [animated, paused])
  const vars = { '--ar-d': `${desktop.width} / ${desktop.height}`, '--ar-t': `${tablet.width} / ${tablet.height}`, '--ar-m': `${mobile.width} / ${mobile.height}`, '--aw-d': `${desktop.width}px`, '--aw-t': `${tablet.width}px`, '--aw-m': `${mobile.width}px` }
  if (fx) { vars['--fx-n'] = fx.repeats; vars['--fx-dur'] = fx.speed === 'normal' ? '2.2s' : '3.4s' }
  const overlay = cta && cta.position.startsWith('overlay')
  const button = cta && (
    <a className={`ad-cta ad-cta-${cta.shape} ad-cta-${cta.size}${cta.effect === 'pulse' ? ' ad-cta-pulse' : ''}${overlay ? ` is-overlay is-${cta.position}` : ''} is-${cta.align}`}
      href={cta.href} {...linkProps(cta.external)} style={{ '--cta-bg': cta.bg, '--cta-fg': cta.color }}>{cta.text}</a>
  )
  return (
    <div ref={ref} className={`ad-piece${fx ? ` ad-fx ad-fx-${fx.name}` : ''}`} style={vars} data-animated={animated || undefined}>
      <div className="ad-media">
        <a className="ad-link" href={creative.href} {...linkProps(creative.external)} title={creative.title || undefined}>
          <Picture sources={creative.sources} still={paused} alt={creative.alt} />
        </a>
        {animated && <button type="button" className="ad-pause" onClick={() => setPaused(value => !value)} aria-pressed={paused} aria-label={paused ? 'Reproduzir a animação deste anúncio' : 'Pausar a animação deste anúncio'}>{paused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}</button>}
        {overlay && button}
      </div>
      {!overlay && button && <div className={`ad-cta-row is-${cta.align}`}>{button}</div>}
    </div>
  )
}

/**
 * Bloco publicitário: 1 a 3 peças lado a lado numa posição. O servidor escolhe as peças (rodízio individual); aqui só se decide quantas
 * CABEM na largura real do contêiner — nunca se comprime, corta ou deforma uma peça. `limit` vem do orçamento de anúncios individuais do artigo.
 */
export function CreativeAd({ ad, variant, className, style, format, limit }) {
  const preview = useAdsPreview()
  const boxRef = useRef(null)
  const [width, setWidth] = useState(null)
  const list = ad.creatives?.length ? ad.creatives : [ad.creative]
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return undefined
    const measure = () => setWidth(box.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const device = deviceFor(typeof document === 'undefined' ? 1280 : document.documentElement.clientWidth || window.innerWidth)
  const fit = list.length > 1 && width ? fitCount(list.map(creative => nominalWidth(creative, device)), width) : 1
  const shown = list.slice(0, Math.max(1, Math.min(fit, limit ?? list.length)))
  return (
    <aside ref={boxRef} className={`ad ad-${variant} ad-f-${format} ad-creative${shown.length > 1 ? ' ad-block' : ''} ${className}`} data-ad-key={ad.key} data-ad-format={format} data-ad-count={shown.length} aria-label="Publicidade" style={style}>
      <small>PUBLICIDADE</small>
      <div className="ad-pieces">{shown.map(creative => <Piece key={creative.token || creative.href} creative={creative} preview={preview} />)}</div>
    </aside>
  )
}
