import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { useViewportWidth } from '../hooks/useAdPlan'
import { useResource } from '../hooks/useResource'

/**
 * Módulos editoriais compartilhados (Home, leitura, listagens e futuros módulos: enciclopédia, personagens, eventos,
 * linha do tempo, glossário, documentos, bibliografia). Dados: /api/editorial/ — uma requisição, sem o corpo dos artigos.
 */
const pad2 = value => String(value ?? '').padStart(2, '0')
const NONE = { latest: [], most_read: [] }

export function useEditorial(limit = 12, enabled = true) {
  const res = useResource(enabled ? `/editorial/?limit=${limit}` : null)
  const data = res.data || NONE
  return { status: res.status, latest: data.latest || [], mostRead: data.most_read || [] }
}

const articleTo = item => item.href || `/artigos/${item.slug}`
const themeTo = item => item.href || `/artigos?tema=${encodeURIComponent(item.slug)}`

/** Imagem editorial: capa real (WebP responsiva, lazy) ou a arte de reserva compartilhada dos cards. */
export function EditorialImage({ image, label, number, sizes = '120px', eager = false }) {
  return image?.url
    ? <img src={image.url} srcSet={image.srcset || undefined} sizes={sizes} alt={image.alt || ''} width={image.width || undefined} height={image.height || undefined} style={image.position ? { objectPosition: image.position } : undefined} loading={eager ? 'eager' : 'lazy'} decoding="async" />
    : <span className="acard-fallback"><small>{label}</small>{number !== undefined && number !== null && <b>{pad2(number)}</b>}</span>
}

/** Lista compacta [miniatura] [categoria/tema + título]; `numbered` para rankings; `kind="theme"` para coleções. */
export function CompactList({ items, numbered = false, kind = 'article', date = false }) {
  return (
    <ol className={`ed-list${numbered ? ' is-numbered' : ''}`}>
      {items.map((item, index) => {
        const isTheme = kind === 'theme'
        const isLink = kind === 'link'
        const to = isLink ? item.href : isTheme ? themeTo(item) : articleTo(item)
        const kicker = item.kicker ?? (isTheme ? item.category?.name : (item.theme?.category?.name || item.theme?.name))
        return (
          <li key={item.slug || item.href}>
            {numbered && <span className="ed-rank" aria-hidden="true">{pad2(index + 1)}</span>}
            <Link className="ed-thumb" to={to} tabIndex={-1} aria-hidden="true"><EditorialImage image={item.cover_image} label={kicker} number={isTheme || isLink ? null : item.article_number} sizes="72px" /></Link>
            <div className="ed-list-body">
              {kicker && <small>{kicker}</small>}
              <Link className="ed-list-title" to={to}>{item.title || item.name}</Link>
              {isTheme && item.article_count != null && <span className="ed-list-meta">{item.article_count} {item.article_count === 1 ? 'artigo' : 'artigos'}</span>}
              {!isTheme && date && item.published_at && <span className="ed-list-meta">{new Date(item.published_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}</span>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** Quadro editorial com título, conteúdo e link final opcional. */
export function EditorialBox({ title, link, linkLabel = 'Ver todos', variant = '', children, id }) {
  const autoId = useId()
  const titleId = id || autoId
  return (
    <section className={`ed-box ${variant}`} aria-labelledby={titleId}>
      <h3 className="ed-box-title" id={titleId}>{title}</h3>
      {children}
      {link && <Link className="ed-box-link" to={link}>{linkLabel} <ArrowRight size={14} aria-hidden="true" /></Link>}
    </section>
  )
}

/**
 * Carrossel "Estudos selecionados": navegação manual (setas, indicadores e teclado), sem reprodução automática.
 * Um único item vira destaque estático; nunca duplica artigos. Transição suave desativada com prefers-reduced-motion.
 */
export function ArticleCarousel({ items, title = 'Estudos selecionados', labelledBy, autoplay = 0 }) {
  const [current, setCurrent] = useState(0)
  const titleId = useId()
  const count = items.length
  const auto = useAutoplay(count, () => setCurrent(value => (value + 1) % Math.max(count, 1)), { delay: autoplay, enabled: autoplay > 0 })
  if (!count) return null
  const index = current % count
  const go = next => setCurrent((next + count) % count)
  const slide = (item, i, active) => {
    const kicker = item.theme?.category?.name || item.theme?.name
    return (
      <article key={item.slug} className="ed-slide" aria-roledescription={count > 1 ? 'slide' : undefined} aria-label={count > 1 ? `${i + 1} de ${count}` : undefined} aria-hidden={active ? undefined : true} inert={!active}>
        <Link className="ed-slide-link" to={articleTo(item)}>
          <EditorialImage image={item.cover_image} label={kicker} number={item.article_number} sizes="(max-width: 1100px) 100vw, 420px" eager={i === 0} />
          <span className="ed-slide-caption">{kicker && <small>{kicker}</small>}<b>{item.title}</b></span>
        </Link>
      </article>
    )
  }
  return (
    <section className={`ed-carousel${labelledBy ? ' is-headless' : ''}`} aria-roledescription={count > 1 ? 'carrossel' : undefined} aria-labelledby={labelledBy || titleId} {...auto.bind}>
      {/* Com labelledBy, o título fica no cabeçalho externo (alinhamento da Home) e as setas acompanham os indicadores. */}
      {!labelledBy && <div className="ed-carousel-head"><h3 className="ed-box-title" id={titleId}>{title}</h3></div>}
      <div className="ed-carousel-view" onKeyDown={event => { if (count > 1 && event.key === 'ArrowLeft') go(index - 1); if (count > 1 && event.key === 'ArrowRight') go(index + 1) }}>
        <div className="ed-carousel-track" style={{ transform: `translateX(-${index * 100}%)` }} aria-live={auto.playing ? 'off' : 'polite'}>
          {items.map((item, i) => slide(item, i, i === index))}
        </div>
      </div>
      {count > 1 && <div className="ed-carousel-foot">
        <button type="button" className="ed-carousel-arrow" onClick={() => go(index - 1)} aria-label="Estudo anterior"><ChevronLeft size={17} aria-hidden="true" /></button>
        <div className="ed-dots" role="group" aria-label="Escolher estudo">
          {items.map((item, i) => <button key={item.slug} type="button" className={i === index ? 'is-active' : ''} aria-label={`Estudo ${i + 1}: ${item.title}`} aria-current={i === index ? 'true' : undefined} onClick={() => go(i)} />)}
        </div>
        <button type="button" className="ed-carousel-arrow" onClick={() => go(index + 1)} aria-label="Próximo estudo"><ChevronRight size={17} aria-hidden="true" /></button>
        <AutoplayToggle auto={auto} />
      </div>}
    </section>
  )
}

/** Faixa de descoberta após os resultados: quadros com 3+ itens; nada aparece sem conteúdo suficiente. */
export function DiscoveryBand({ boxes, label = 'Descubra mais' }) {
  const visible = boxes.filter(box => box && box.items.length >= 3)
  if (!visible.length) return null
  return (
    <section className={`ed-band${visible.length === 1 ? ' is-single' : ''}`} aria-label={label}>
      {visible.map(box => <EditorialBox key={box.title} title={box.title} link={box.link} linkLabel={box.linkLabel}><CompactList items={box.items} numbered={box.numbered} kind={box.kind} date={box.date} /></EditorialBox>)}
    </section>
  )
}

/* ---------- Reprodução automática acessível (carrosséis) ---------- */
function useReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)'
  const [reduce, setReduce] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches)
  useEffect(() => {
    const media = window.matchMedia?.(query)
    if (!media) return undefined
    const onChange = () => setReduce(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  return reduce
}

/**
 * Avança sozinho a cada `delay` ms quando há mais de uma posição. Pausa com o cursor sobre o carrossel, com foco dentro dele,
 * após toque, com a aba oculta e pelo botão Pausar; desligado com prefers-reduced-motion.
 */
export function useAutoplay(count, advance, { delay = 6500, enabled = true } = {}) {
  const reduce = useReducedMotion()
  const [stopped, setStopped] = useState(false)
  const [hold, setHold] = useState(false)
  const step = useRef(advance)
  step.current = advance
  const available = enabled && count > 1 && !reduce
  const playing = available && !stopped && !hold
  useEffect(() => {
    if (!playing) return undefined
    const timer = window.setInterval(() => { if (!document.hidden) step.current() }, delay)
    return () => window.clearInterval(timer)
  }, [playing, delay])
  const bind = {
    onMouseEnter: () => setHold(true),
    onMouseLeave: () => setHold(false),
    onFocus: () => setHold(true),
    onBlur: event => { if (!event.currentTarget.contains(event.relatedTarget)) setHold(false) },
    onTouchStart: () => setHold(true),
  }
  const toggle = useCallback(() => setStopped(value => !value), [])
  return { available, playing, stopped, toggle, bind }
}

function AutoplayToggle({ auto }) {
  if (!auto.available) return null
  return (
    <button type="button" className="ed-carousel-play" onClick={auto.toggle} aria-pressed={auto.stopped} aria-label={auto.stopped ? 'Retomar reprodução automática' : 'Pausar reprodução automática'}>
      {auto.stopped ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
    </button>
  )
}

/**
 * Carrossel horizontal de cards (temas, personagens, obras…): 3/2/1 itens visíveis por padrão (desktop/tablet/celular),
 * setas laterais, indicadores e reprodução automática opcional. Com itens que cabem na tela, vira uma grade estática
 * equilibrada; nunca duplica itens. Só desliza no eixo horizontal (sem deslocar a página).
 */
export function CardCarousel({ items, renderItem, getKey = item => item.slug, label, perView = { desktop: 3, tablet: 2, mobile: 1 }, autoplay = 0, className = '', loop = false }) {
  const width = useViewportWidth()
  const per = Math.max(1, width <= 600 ? perView.mobile : width <= 1100 ? perView.tablet : perView.desktop)
  const count = items.length
  // `loop`: avança em ciclo, um item por vez (uma posição por item, como os indicadores do modelo), sem duplicar itens na tela.
  const ring = loop && count > 1
  const positions = ring ? count : Math.max(1, count - per + 1)
  const [start, setStart] = useState(0)
  const auto = useAutoplay(positions, () => setStart(value => (value + 1) % positions), { delay: autoplay, enabled: autoplay > 0 })
  if (!count) return null
  const pos = Math.min(start, positions - 1)
  const moving = positions > 1
  const go = next => setStart((next + positions) % positions)
  const onKeyDown = event => {
    if (!moving) return
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(pos - 1) }
    if (event.key === 'ArrowRight') { event.preventDefault(); go(pos + 1) }
  }
  return (
    <section className={`cc ${className}${moving ? ' is-moving' : ' is-static'}`} style={{ '--per': per }} aria-roledescription={moving ? 'carrossel' : undefined} aria-label={label} {...(moving ? auto.bind : {})}>
      {moving && <button type="button" className="cc-arrow is-prev" onClick={() => go(pos - 1)} aria-label="Itens anteriores"><ChevronLeft size={18} aria-hidden="true" /></button>}
      <div className="cc-view" onKeyDown={onKeyDown}>
        <ul key={ring ? `ring-${pos}` : 'track'} className={`cc-track${ring ? ' is-ring' : ''}`} style={moving && !ring ? { transform: `translateX(calc((100% + var(--cc-gap)) / ${per} * ${-pos}))` } : undefined} aria-live={moving && !auto.playing ? 'polite' : 'off'}>
          {(ring ? [...items.slice(pos), ...items.slice(0, pos)] : items).map((item, i) => {
            const hidden = moving && (ring ? i >= per : (i < pos || i >= pos + per))
            return <li key={getKey(item)} className="cc-item" aria-hidden={hidden || undefined} inert={hidden}>{renderItem(item, i)}</li>
          })}
        </ul>
      </div>
      {moving && <button type="button" className="cc-arrow is-next" onClick={() => go(pos + 1)} aria-label="Próximos itens"><ChevronRight size={18} aria-hidden="true" /></button>}
      {moving && <div className="cc-foot">
        <div className="ed-dots" role="group" aria-label={`Posição em ${label}`}>
          {Array.from({ length: positions }, (_, i) => <button key={i} type="button" className={i === pos ? 'is-active' : ''} aria-label={`Posição ${i + 1} de ${positions}`} aria-current={i === pos ? 'true' : undefined} onClick={() => go(i)} />)}
        </div>
        <AutoplayToggle auto={auto} />
      </div>}
    </section>
  )
}

/** Ação de um módulo ainda não disponível: texto "Em breve", sem link (nunca um atalho quebrado). */
export function ModuleAction({ to, children }) {
  return to
    ? <Link className="mod-action" to={to}>{children} <ArrowRight size={14} aria-hidden="true" /></Link>
    : <span className="mod-action is-soon" aria-disabled="true">{children} <em>Em breve</em></span>
}

/** Atalho editorial horizontal [imagem] [título, texto, ação] — ex.: "Explore a biblioteca". */
export function ShortcutCard({ image, title, text, to, cta }) {
  return (
    <Link className="shortcut-card" to={to}>
      <span className="shortcut-media"><EditorialImage image={image} sizes="(max-width: 760px) 34vw, 200px" /></span>
      <span className="shortcut-body"><h3>{title}</h3><p>{text}</p><b>{cta} <ArrowRight size={15} aria-hidden="true" /></b></span>
    </Link>
  )
}

/** Destaque com imagem panorâmica e lista lateral (eventos, documentos e coleções). */
export function Spotlight({ main, side = [], tone = 'dark', sideStyle = 'box' }) {
  return (
    <div className={`spot spot-${tone} spot-side-${sideStyle}`}>
      <article className="spot-main">
        <EditorialImage image={main.image} sizes="(max-width: 1100px) 100vw, 760px" />
        <div className="spot-body">
          {main.kicker && <small>{main.kicker}</small>}
          <h3>{main.title}</h3>
          {main.text && <p>{main.text}</p>}
          {main.cta && (main.ctaStyle === 'link'
            ? <ModuleAction to={main.to}>{main.cta}</ModuleAction>
            : main.to ? <Link className="button button-arrow" to={main.to}>{main.cta} <ArrowRight /></Link> : <span className="button is-soon" aria-disabled="true">{main.cta} · em breve</span>)}
        </div>
      </article>
      <ul className="spot-side">
        {side.map(item => (
          <li key={item.title} className="spot-item">
            <span className="spot-thumb"><EditorialImage image={item.image} sizes="140px" /></span>
            <span className="spot-item-body"><b>{item.title}</b>{item.text && <span>{item.text}</span>}<ModuleAction to={item.to}>{item.cta}</ModuleAction></span>
          </li>
        ))}
      </ul>
    </div>
  )
}
