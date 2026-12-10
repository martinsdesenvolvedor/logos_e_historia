import { motion } from 'framer-motion'
import { ArrowRight, BookOpen, Bookmark, BookmarkCheck, Clock, Eye, Layers, ShieldCheck } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { del, post } from '../api'
import { track } from '../lib/analytics'
import { resolveCategoryIcon } from '../data/categoryIcons'
import { isRailKey, planRails, toList } from '../lib/adPolicy'
import { useAdsPreview } from '../hooks/useAdPlan'
import { CreativeAd } from './AdCreative'

const reveal = { hidden: { opacity: 0, y: 18 }, visible: { opacity: 1, y: 0 } }

export function Reveal({ children, className = '', delay = 0, as = 'div' }) {
  const Component = motion[as]
  return <Component className={className} variants={reveal} initial="hidden" whileInView="visible" viewport={{ once: true, amount: .12 }} transition={{ duration: .55, delay, ease: [.22, 1, .36, 1] }}>{children}</Component>
}

export function SectionHeading({ eyebrow, title, link, linkLabel = 'Ver todos', description }) {
  return <div className="section-head"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2>{description && <p className="section-desc">{description}</p>}</div>{link && <Link to={link}>{linkLabel} <ArrowRight /></Link>}</div>
}

const pad2 = value => String(value ?? '').padStart(2, '0')

/** Favorito do card: reutiliza a API de salvos e o fluxo de login existentes. */
export function SaveToggle({ article }) {
  const { user } = useAuth()
  const location = useLocation()
  const [saved, setSaved] = useState(Boolean(article.saved))
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState('')
  useEffect(() => { setSaved(Boolean(article.saved)) }, [article.slug, article.saved])
  useEffect(() => { if (!flash) return undefined; const t = window.setTimeout(() => setFlash(''), 2200); return () => window.clearTimeout(t) }, [flash])
  if (!user) return <Link className="acard-save" to="/entrar" state={{ from: location.pathname + location.search }} title="Entre para salvar este artigo" aria-label={`Entre para salvar ${article.title}`}><Bookmark size={16} aria-hidden="true" /></Link>
  const toggle = async () => {
    setBusy(true)
    try {
      const data = saved ? await del(`/articles/${article.slug}/save/`) : await post(`/articles/${article.slug}/save/`)
      setSaved(Boolean(data?.saved)); setFlash(data?.saved ? 'Salvo' : 'Removido')
      if (data?.saved) track('article_save', { article_slug: article.slug })
    } catch { setFlash('Erro') } finally { setBusy(false) }
  }
  const label = saved ? 'Remover dos salvos' : 'Salvar artigo'
  return (
    <span className="acard-save-wrap">
      <button type="button" className={`acard-save${saved ? ' is-on' : ''}`} aria-pressed={saved} disabled={busy} onClick={toggle} title={label} aria-label={`${label}: ${article.title}`}>{saved ? <BookmarkCheck size={16} aria-hidden="true" /> : <Bookmark size={16} aria-hidden="true" />}</button>
      <span className="acard-flash" role="status">{flash}</span>
    </span>
  )
}

/** Card padrão de artigo (Biblioteca, filtros, Home "Novos na biblioteca" e Meus artigos salvos). `action` substitui o favorito. */
export function ArticleCard({ article, index = 0, action }) {
  const to = article.href || `/artigos/${article.slug}`
  const cover = article.cover_image
  const category = article.theme?.category?.name
  return (
    <Reveal as="article" className="acard" delay={Math.min(index * .05, .15)}>
      <Link className="acard-cover" to={to} tabIndex={-1} aria-hidden="true">{cover?.url
        ? <img src={cover.url} srcSet={cover.srcset || undefined} sizes="(max-width: 600px) 100vw, (max-width: 1100px) 50vw, 380px" alt="" width={cover.width || undefined} height={cover.height || undefined} style={cover.position ? { objectPosition: cover.position } : undefined} loading="lazy" decoding="async" />
        : <span className="acard-fallback"><small>{category}</small>{article.article_number != null && <b>{pad2(article.article_number)}</b>}</span>}</Link>
      <div className="acard-body">
        <small className="acard-kicker">{category && <span>{category}</span>}<span>{article.theme?.name}{article.article_number != null && ` · nº ${pad2(article.article_number)}`}</span></small>
        <h3><Link to={to}>{article.title}</Link></h3>
        {article.excerpt && <p>{article.excerpt}</p>}
        <div className="acard-foot">
          {article.reading_time != null && <span title="Tempo estimado de leitura"><Clock size={14} aria-hidden="true" />{article.reading_time} min</span>}
          {article.views !== null && <span title="Visualizações do artigo"><Eye size={14} aria-hidden="true" />{article.views || 0}</span>}
          {action ?? <SaveToggle article={article} />}
          <Link className="acard-read" to={to}>Ler artigo <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
      </div>
    </Reveal>
  )
}

/** Card padrão de categoria (Home, Biblioteca e demais páginas públicas). */
export function CategoryTopic({ category, cta = 'Explorar categoria' }) {
  const Icon = resolveCategoryIcon(category)
  return <Link to={`/artigos?categoria=${category.slug}`} className="cat-card"><span className="cat-card-icon" aria-hidden="true"><Icon size={20} strokeWidth={1.8} /></span><h3>{category.name}</h3><p>{category.description}</p><b>{cta}<ArrowRight size={15} aria-hidden="true" /></b></Link>
}

/**
 * Espaço publicitário identificado. Só ocupa lugar quando a posição está ativa no painel;
 * a altura mínima é reservada antes de qualquer anúncio para não deslocar o conteúdo.
 * Nesta fase não há integração com redes de anúncios: apenas a reserva visual.
 */
/** Espaço publicitário (reserva visual de homologação; sem rede de anúncios). variant: horizontal | vertical | rectangle. */
/**
 * Espaço publicitário reservado (componente único para todas as páginas e módulos futuros).
 * Reserva altura por dispositivo (computador / tablet / celular) e, se configurada, a largura do formato — sem deslocamento de layout.
 * variant: horizontal (faixa), vertical (laterais), cell (célula de grade), inarticle (entre blocos do artigo).
 */
export function AdSlot({ ad, variant = 'horizontal', className = '', style: extra, limit }) {
  if (!ad) return null
  const style = { ...extra, '--ad-h': `${ad.min_height_desktop}px`, '--ad-h-t': `${ad.min_height_tablet || ad.min_height_desktop}px`, '--ad-h-m': `${ad.min_height_mobile}px` }
  if (ad.width) style['--ad-w'] = `${ad.width}px`
  const format = ad.format || 'responsive'
  if (ad.creative) return <CreativeAd ad={ad} variant={variant} className={className} style={style} format={format} limit={limit} />
  return <aside className={`ad ad-${variant} ad-f-${format}${ad.width ? ' has-w' : ''} ${className}`} data-ad-key={ad.key} data-ad-format={format} aria-label="Publicidade" style={style}><small>PUBLICIDADE</small><span>Espaço reservado</span></aside>
}

/**
 * Renderiza uma grade com anúncios intercalados conforme `layout` (lib/adPolicy → layoutGrid), sem substituir itens.
 * Célula: ocupa uma posição da grade; fileira: ocupa a largura toda entre fileiras completas.
 */
export function withGridAds(items, renderItem, layout, keyOf = item => item.id ?? item.slug) {
  return items.map((item, index) => (
    <Fragment key={keyOf(item)}>
      {renderItem(item, index)}
      {(layout?.[index] || []).map(({ ad, kind }) => (kind === 'row'
        ? <div key={ad.key} className="grid-ad-row acard-grid-ad"><AdSlot ad={ad} /></div>
        : <AdSlot key={ad.key} ad={ad} variant="cell" className={ad.format === 'in-feed' ? 'ad-infeed' : ''} />))}
    </Fragment>
  ))
}

const GLOBAL_REGION = [{ left: 'global-left', right: 'global-right' }]
const sameRails = (a, b) => a.length === b.length && a.every((item, i) => item.ad.key === b[i].ad.key && item.top === b[i].top && item.side === b[i].side)

/**
 * Publicidade lateral por região, nas margens externas do bloco que a contém (container editorial intacto).
 * regions: [{ left, right, mark }] — a 1ª região começa no topo do bloco (laterais globais); `mark(host)` devolve o
 * elemento (ou coordenada Y) onde cada região seguinte começa; sem marca encontrada, a região não existe.
 * Cada lateral só é montada se couber inteira na sua região (sem invadir a seguinte nem o fim da página), se a margem real
 * comportar sua largura e se a página tiver conteúdo suficiente (lib/adPolicy → planRails). Sem sticky/fixed.
 */
export function SideRails({ ads, regions = GLOBAL_REGION, page, content }) {
  const list = useMemo(() => toList(ads), [ads])
  const anchor = useRef(null)
  const preview = useAdsPreview()
  const [placed, setPlaced] = useState([])
  const signature = regions.map(region => `${region.left}|${region.right}`).join(',')
  const regionsRef = useRef(regions)
  regionsRef.current = regions
  useEffect(() => {
    const host = anchor.current?.parentElement
    if (!host || !list.some(ad => isRailKey(ad.key))) { setPlaced(current => (current.length ? [] : current)); return undefined }
    const main = host.closest('main') || document.body
    const check = () => {
      const box = host.getBoundingClientRect()
      const width = document.documentElement.clientWidth
      const margin = Math.min(box.left, width - box.right)
      const regs = regionsRef.current.map(region => {
        if (!region.mark) return { ...region, top: 0 }
        const mark = region.mark(host)
        if (mark == null) return null
        return { ...region, top: (mark instanceof Element ? mark.getBoundingClientRect().top : mark) - box.top }
      })
      const next = planRails(regs, list, { width, margin, limit: main.getBoundingClientRect().bottom - box.top, page, content, preview })
      setPlaced(current => (sameRails(current, next) ? current : next))
    }
    check()
    const observer = new ResizeObserver(check)
    observer.observe(host); observer.observe(main); observer.observe(document.documentElement)
    window.addEventListener('resize', check)
    return () => { observer.disconnect(); window.removeEventListener('resize', check) }
  }, [list, signature, page, content, preview])
  return <span ref={anchor} className="ad-rails-anchor">{placed.map(({ ad, side, top }) => <AdSlot key={ad.key} ad={ad} variant="vertical" className={`ad-rail is-${side}`} style={{ top: `${top}px` }} />)}</span>
}

/** Marca de região nas grades: faixa entre fileiras, se houver; senão o card de índice `index` (início da fileira). */
export const gridMark = (selector, index, preferRow = false) => host => {
  const row = preferRow && host.querySelector(`${selector} > .grid-ad-row`)
  return row || host.querySelectorAll(`${selector} > :not(.ad):not(.grid-ad-row)`)[index] || null
}

export function TrustNote() {
  return <div className="trust"><ShieldCheck /><span>Conteúdo original, fontes indicadas e compromisso editorial.</span></div>
}

export function EmptyState({ title = 'Nenhum conteúdo encontrado', children }) {
  return <div className="empty-state"><span aria-hidden="true">LH</span><h2>{title}</h2>{children && <p>{children}</p>}</div>
}

/** Card padrão de tema: coleção editorial com capa própria (Home e página Temas). */
export function ThemeCard({ theme, sizes = '(max-width: 600px) 100vw, (max-width: 1100px) 50vw, 380px' }) {
  const to = theme.href || `/artigos?tema=${theme.slug}`
  const count = theme.article_count || 0
  const countLabel = theme.article_count == null ? 'Coleção de artigos' : `${count} ${count === 1 ? 'artigo' : 'artigos'}`
  const image = theme.cover_image
  return (
    <Link to={to} className="tcard">
      <span className="tcard-cover">{image?.url
        ? <img src={image.url} srcSet={image.srcset || undefined} sizes={sizes} alt={image.alt || ''} width={image.width || undefined} height={image.height || undefined} loading="lazy" decoding="async" />
        : <span className="tcard-fallback" aria-hidden="true"><Layers size={30} strokeWidth={1.5} /><b>{theme.name}</b>{theme.category?.name && <small>{theme.category.name}</small>}</span>}</span>
      <span className="tcard-body">
        {theme.category?.name && <small className="tcard-kicker">{theme.category.name}</small>}
        <h3>{theme.name}</h3>
        <p>{theme.description}</p>
        <span className="tcard-foot"><span><BookOpen size={15} aria-hidden="true" />{countLabel}</span><b>Explorar tema<ArrowRight size={14} aria-hidden="true" /></b></span>
      </span>
    </Link>
  )
}
