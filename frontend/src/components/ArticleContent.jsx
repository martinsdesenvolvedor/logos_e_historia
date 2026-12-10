import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { adsUrl } from '../lib/adApi'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, BookOpen, Bookmark, BookmarkCheck, CalendarDays, ChevronDown, Clock, Eye, Link2, ListVideo, MessageCircle, Play, Printer, Share2, Smartphone } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { AdSlot, SideRails } from './Editorial'
import { useResource } from '../hooks/useResource'
import { useAdPlan } from '../hooks/useAdPlan'
import { CompactList, EditorialBox, useEditorial } from './EditorialModules'
import { sidebarLatest } from '../lib/editorial'
import { adAllowed, countWords, planInArticle, toList } from '../lib/adPolicy'
import { allocateInArticle } from '../lib/adLayout'
import { useScrollSpy } from '../hooks/useScrollSpy'
import { useAuth } from '../context/AuthContext'
import { del, post } from '../api'
import { setPageContext, track } from '../lib/analytics'
import { Breadcrumbs } from './Breadcrumbs'
import { BookShelf, BookSideList } from './BookCard'
import { ArticleNotes } from './ArticleNotes'
import { enhanceRichHtml } from '../lib/richHtml'
import { useDirectionalSticky } from '../hooks/useDirectionalSticky'

const pad = value => String(value).padStart(2, '0')
const fmt = value => new Intl.NumberFormat('pt-BR').format(value || 0)
const SCALES = [0.9, 1, 1.1, 1.2]
const SCALE_KEY = 'logos-reading-scale'
const publicUrl = article => `${window.location.origin}/artigos/${article.slug}`

/** Neste tema: posição real na sequência publicada (não é histórico pessoal de leitura). */
function StudyCard({ article }) {
  const study = article.study
  const percent = study?.total ? Math.round((study.position / study.total) * 100) : 0
  return (
    <section className="side-block study-card" aria-labelledby="study-title">
      <small id="study-title">NESTE TEMA</small>
      {article.theme?.category?.name && <span className="study-category">{article.theme.category.name}</span>}
      <b>{article.theme?.name}</b>
      <span className="study-number">Artigo nº {pad(article.article_number)}</span>
      {study?.total > 0 && <>
        <div className="study-progress" role="progressbar" aria-label="Posição na sequência de estudos do tema" aria-valuemin={1} aria-valuemax={study.total} aria-valuenow={study.position} aria-valuetext={`${study.position}º de ${study.total}`}><span style={{ width: `${percent}%` }} /></div>
        <span className="study-position">{study.position}º de {study.total} {study.total === 1 ? 'artigo publicado' : 'artigos publicados'}</span>
      </>}
      <Link className="side-link" to={`/artigos?tema=${article.theme?.slug}`}>Ver todos os artigos do tema <ArrowRight aria-hidden="true" /></Link>
    </section>
  )
}

/** Salvar, compartilhar, imprimir e tamanho do texto. */
function ReadingTools({ article, scale, setScale }) {
  const { user } = useAuth()
  const location = useLocation()
  const [saved, setSaved] = useState(Boolean(article.saved))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [shareOpen, setShareOpen] = useState(false)
  const shareRef = useRef(null)
  useEffect(() => { setSaved(Boolean(article.saved)) }, [article.slug, article.saved])
  useEffect(() => { if (!message) return undefined; const timer = window.setTimeout(() => setMessage(''), 3500); return () => window.clearTimeout(timer) }, [message])
  useEffect(() => {
    if (!shareOpen) return undefined
    const close = event => { if (!shareRef.current?.contains(event.target)) setShareOpen(false) }
    const esc = event => { if (event.key === 'Escape') setShareOpen(false) }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [shareOpen])
  const url = publicUrl(article)
  const toggleSave = async () => {
    setBusy(true)
    try {
      const data = saved ? await del(`/articles/${article.slug}/save/`) : await post(`/articles/${article.slug}/save/`)
      setSaved(Boolean(data?.saved)); setMessage(data?.saved ? 'Artigo salvo nos seus favoritos.' : 'Artigo removido dos salvos.')
      if (data?.saved) track('article_save', { article_slug: article.slug })
    } catch { setMessage('Não foi possível atualizar os salvos. Tente novamente.') } finally { setBusy(false) }
  }
  const shared = method => track('share', { method, content_type: 'artigo', item_id: article.slug })
  const copyLink = async () => {
    let ok = false
    try { await navigator.clipboard.writeText(url); ok = true } catch {
      const area = document.createElement('textarea'); area.value = url; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0'
      document.body.appendChild(area); area.select(); ok = document.execCommand('copy'); area.remove()
    }
    if (ok) shared('copiar_link')
    setMessage(ok ? 'Link copiado.' : 'Não foi possível copiar o link.'); setShareOpen(false)
  }
  const nativeShare = async () => { try { await navigator.share({ title: article.title, text: article.excerpt, url }); shared('dispositivo') } catch { /* cancelado */ } setShareOpen(false) }
  const changeScale = value => { setScale(value); localStorage.setItem(SCALE_KEY, String(value)) }
  const index = SCALES.indexOf(scale)
  return (
    <section className="side-block reading-tools" aria-label="Recursos de leitura">
      <small>RECURSOS DE LEITURA</small>
      <div className="tool-row">
        {user
          ? <button type="button" className={`tool-btn ${saved ? 'is-on' : ''}`} aria-pressed={saved} disabled={busy} onClick={toggleSave}>{saved ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}<span>{saved ? 'Artigo salvo' : 'Salvar artigo'}</span></button>
          : <Link className="tool-btn" to="/entrar" state={{ from: location.pathname }} title="Entre para salvar este artigo"><Bookmark aria-hidden="true" /><span>Salvar artigo</span></Link>}
        <div className="share-wrap" ref={shareRef}>
          <button type="button" className="tool-btn" aria-haspopup="true" aria-expanded={shareOpen} onClick={() => setShareOpen(value => !value)}><Share2 aria-hidden="true" /><span>Compartilhar artigo</span></button>
          {shareOpen && (
            <div className="share-menu" role="menu">
              {typeof navigator.share === 'function' && <button type="button" role="menuitem" onClick={nativeShare}><Smartphone aria-hidden="true" /> Compartilhar no dispositivo</button>}
              <a role="menuitem" href={`https://wa.me/?text=${encodeURIComponent(`${article.title} — ${url}`)}`} target="_blank" rel="noopener noreferrer" onClick={() => { shared('whatsapp'); setShareOpen(false) }}><MessageCircle aria-hidden="true" /> WhatsApp</a>
              <button type="button" role="menuitem" onClick={copyLink}><Link2 aria-hidden="true" /> Copiar link</button>
            </div>
          )}
        </div>
        <button type="button" className="tool-btn" onClick={() => window.print()}><Printer aria-hidden="true" /><span>Imprimir artigo</span></button>
      </div>
      <div className="font-row" role="group" aria-label="Tamanho do texto">
        <span>Tamanho do texto</span>
        <div>
          <button type="button" onClick={() => changeScale(SCALES[index - 1])} disabled={index <= 0} aria-label="Diminuir texto" title="Diminuir texto">A−</button>
          <button type="button" onClick={() => changeScale(1)} aria-pressed={scale === 1} aria-label="Tamanho padrão" title="Tamanho padrão">A</button>
          <button type="button" onClick={() => changeScale(SCALES[index + 1])} disabled={index >= SCALES.length - 1} aria-label="Aumentar texto" title="Aumentar texto">A+</button>
        </div>
      </div>
      {!user && <p className="tool-note">Para salvar, <Link to="/entrar" state={{ from: location.pathname }}>entre na sua conta</Link>; você volta a este artigo em seguida.</p>}
      <p className="tool-status" role="status" aria-live="polite">{message}</p>
    </section>
  )
}

/** Índice gerado a partir dos títulos reais; não aparece quando o artigo não tem subtítulos. */
function ArticleToc({ article }) {
  const { headings, activeId } = useScrollSpy('.article .prose', article?.content)
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 901px)').matches)
  const goTo = (event, id) => {
    const target = document.getElementById(id)
    if (!target) return
    event.preventDefault()
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const navbar = document.querySelector('body > #root header, header.site-header, header')?.getBoundingClientRect().bottom || 80
    window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - navbar - 24), behavior: reduce ? 'auto' : 'smooth' }) // compensa a navbar fixa
    window.history.replaceState(window.history.state, '', `#${id}`)
    if (!window.matchMedia('(min-width: 901px)').matches) setOpen(false)
  }
  if (!headings.length) return null
  return (
    <details className="side-block article-toc" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary><small>NESTE ARTIGO</small><ChevronDown aria-hidden="true" /></summary>
      <nav aria-label="Neste artigo">{headings.map(item => <a className={`${item.level} ${activeId === item.id ? 'active' : ''}`} aria-current={activeId === item.id ? 'location' : undefined} href={`#${item.id}`} key={item.id} onClick={event => goTo(event, item.id)}>{item.text}</a>)}</nav>
    </details>
  )
}

function VideoSupport({ article }) {
  const playlist = article.theme?.youtube_playlist_url
  if (!article.youtube_url && !playlist) return null
  const details = [article.youtube_season && `Temporada ${article.youtube_season}`, article.youtube_episode && `Episódio ${article.youtube_episode}`, article.video_duration && `Duração ${article.video_duration}`].filter(Boolean)
  return (
    <section className="video-support" aria-label="Apoio audiovisual">
      <span className="video-icon" aria-hidden="true"><Play /></span>
      <div className="video-text"><small>APOIO AUDIOVISUAL</small><b>{article.youtube_url ? 'Assista à aula deste artigo no YouTube' : 'Acompanhe a série deste tema no YouTube'}</b>{details.length > 0 && <span>{details.join(' · ')}</span>}</div>
      <div className="video-actions">
        {article.youtube_url && <a className="button" href={article.youtube_url} target="_blank" rel="noopener noreferrer"><Play aria-hidden="true" /> Assistir ao vídeo</a>}
        {playlist && <a className="video-link" href={playlist} target="_blank" rel="noopener noreferrer"><ListVideo aria-hidden="true" /> Playlist do tema</a>}
      </div>
    </section>
  )
}

function ContinueStudying({ article }) {
  const items = article.study?.recommendations || []
  if (!items.length) return null
  return (
    <section className="side-block continue-study" aria-labelledby="continue-title">
      <small id="continue-title">CONTINUE ESTUDANDO</small>
      <ol>{items.map(item => <li key={item.slug}><Link to={`/artigos/${item.slug}`}><span>Artigo nº {pad(item.article_number)}</span><b>{item.title}</b></Link></li>)}</ol>
    </section>
  )
}

function ArticleFacts({ facts }) {
  if (!facts.length) return null
  return (
    <section className="side-block article-facts" aria-labelledby="facts-title">
      <small id="facts-title">INFORMAÇÕES DO ARTIGO</small>
      <ul>{facts.map(({ icon: Icon, label, title }) => <li key={title}><Icon aria-hidden="true" /><span><span className="sr-only">{title}: </span>{label}</span></li>)}</ul>
    </section>
  )
}

// Parágrafo comum: sem classe/estilo (versículos, citações e destaques costumam vir marcados) e sem mídia, tabela ou componente.
const SPECIAL = 'img,iframe,video,audio,figure,table,blockquote,ul,ol,input,button,script,sup,math,svg'
const NO_ADS = []
// Laterais da leitura: topo (globais); intermediária e inferior só em textos extensos (conteúdo mínimo em palavras).
const proseAt = fraction => host => { const prose = host.querySelector('.prose'); if (!prose) return null; const box = prose.getBoundingClientRect(); return box.top + box.height * fraction }
const ARTICLE_RAILS = [
  { left: 'global-left', right: 'global-right' },
  { left: 'article-rail-mid-left', right: 'article-rail-mid-right', mark: proseAt(0.4) },
  { left: 'article-rail-end-left', right: 'article-rail-end-right', mark: proseAt(0.72) },
] // referência estável: evita recalcular (e renderizar de novo) enquanto a publicidade carrega
const isPlainParagraph = el => el.tagName === 'P' && [...el.attributes].every(attr => attr.name === 'id' || attr.name === 'dir') && !el.querySelector(SPECIAL)

/**
 * Anúncios internos (article-02/03/04): camada de apresentação apenas — o HTML persistido não muda.
 * Os pontos vêm de planInArticle (somente após parágrafos completos); os espaços são montados em nós próprios via portal
 * e removidos ao trocar de artigo, de dispositivo ou ao sair da página. Nunca aparecem na impressão.
 */
function useInArticleAds(proseRef, html, ads, width, enabled, settings) {
  const [slots, setSlots] = useState([])
  const device = width <= 600 ? 'mobile' : width <= 1100 ? 'tablet' : 'desktop'
  useLayoutEffect(() => {
    const prose = proseRef.current
    const list = toList(ads).filter(ad => ad.format === 'in-article')
    if (!enabled || !prose || !list.length || !settings) { setSlots(current => (current.length ? [] : current)); return undefined }
    const children = [...prose.children]
    const blocks = children.map(el => ({ tag: el.tagName, words: el.classList.contains('references') ? 0 : countWords(el.textContent), plain: isPlainParagraph(el) })) // referências finais não contam
    // Blocos (interrupções do texto) × anúncios individuais: o orçamento individual do dispositivo limita o total de peças do artigo.
    const planned = allocateInArticle(planInArticle(blocks, list, { width, settings }), { device, container: prose.clientWidth || width, row: settings.inarticle?.[device] })
    const hosts = planned.map(({ ad, after, count }) => {
      const host = document.createElement('div')
      host.className = 'ad-inarticle-host'
      host.setAttribute('contenteditable', 'false')
      children[after].after(host)
      return { ad, host, count }
    })
    setSlots(hosts)
    return () => hosts.forEach(({ host }) => host.remove())
  }, [html, ads, device, enabled, settings]) // eslint-disable-line react-hooks/exhaustive-deps
  return slots
}

/**
 * article-05: barra lateral editorial, antes do índice (que é fixo ao rolar e não pode cobri-lo).
 * Só aparece com a lateral em coluna própria e quando o texto é longo o bastante para que o anúncio não alongue a página.
 */
function SidebarAd({ ad, width }) {
  const hostRef = useRef(null)
  const [fit, setFit] = useState(false)
  const allowed = adAllowed(ad, { width })
  useEffect(() => {
    const host = hostRef.current
    const aside = host?.parentElement
    if (!allowed || !aside) { setFit(false); return undefined }
    const layout = aside.parentElement
    const main = layout?.querySelector('.article-main')
    const check = () => {
      const twoCols = getComputedStyle(layout).gridTemplateColumns.split(' ').length > 1
      const content = [...aside.children].filter(el => el !== host).reduce((sum, el) => sum + el.offsetHeight, 0)
      setFit(Boolean(main) && twoCols && main.offsetHeight >= content + ad.min_height_desktop + 480)
    }
    check()
    const observer = new ResizeObserver(check)
    observer.observe(aside); if (main) observer.observe(main)
    window.addEventListener('resize', check)
    return () => { observer.disconnect(); window.removeEventListener('resize', check) }
  }, [allowed, ad?.min_height_desktop]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!ad) return null
  return <div ref={hostRef} className="sidebar-ad-host">{allowed && fit && <AdSlot ad={ad} variant="cell" className="ad-sidebar" />}</div>
}

/**
 * Corpo do artigo: usado pela página pública (reader) e pela pré-visualização do painel (mesma aparência, sem recursos do leitor).
 */
export function ArticleContent({ article, children, reader = false }) {
  // Objeto estável: o React 19 regrava o HTML quando a referência muda, o que apagaria os ids gerados para o índice.
  const rich = useMemo(() => enhanceRichHtml(article.content, article.cited_references), [article.content, article.cited_references])
  const html = useMemo(() => ({ __html: rich.html }), [rich])
  // categoria e tema acompanham a visita do artigo (estatísticas editoriais agregadas)
  useEffect(() => {
    if (reader) setPageContext(`/artigos/${article.slug}`, { article_slug: article.slug, article_category: article.theme?.category?.slug, article_theme: article.theme?.slug })
  }, [reader, article.slug, article.theme])
  const [scale, setScale] = useState(() => { const value = Number(localStorage.getItem(SCALE_KEY)); return SCALES.includes(value) ? value : 1 })
  const date = article.published_at ? new Date(article.published_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) : null
  const facts = [
    date && { icon: CalendarDays, label: date, title: 'Data de publicação' },
    article.reading_time && { icon: Clock, label: `${article.reading_time} min de leitura`, title: 'Tempo estimado de leitura' },
    reader && { icon: Eye, label: `${fmt(article.views)} ${article.views === 1 ? 'visualização' : 'visualizações'}`, title: 'Visualizações' },
    reader && article.comments_count !== undefined && { icon: MessageCircle, label: `${fmt(article.comments_count)} ${article.comments_count === 1 ? 'comentário' : 'comentários'}`, title: 'Comentários publicados' },
  ].filter(Boolean)
  const adsRes = useResource(reader ? adsUrl('article') : null) // publicidade só na leitura pública (nunca na pré-visualização)
  const pageAds = reader && Array.isArray(adsRes.data) ? adsRes.data : NO_ADS
  const adConfig = useResource(reader ? '/ads/settings/' : null) // limites da publicidade interna por dispositivo (painel)
  const { plan, width } = useAdPlan(pageAds, {}, { page: 'article' })
  const words = useMemo(() => countWords(String(article.content || '').replace(/<[^>]+>/g, ' ')), [article.content])
  const proseRef = useRef(null)
  const sidebarRef = useRef(null)
  useDirectionalSticky(sidebarRef, reader) // coluna lateral que acompanha a rolagem nos dois sentidos (só na leitura pública)
  // Últimos publicados (estático, discreto): sem o artigo aberto, rascunhos ou os já indicados em Continue estudando.
  const editorial = useEditorial(10, reader)
  const latestItems = sidebarLatest(editorial.latest, article.slug, (article.study?.recommendations || []).map(item => item.slug))
  const latestBox = latestItems.length > 0 && <EditorialBox variant="side-latest" title="Últimos artigos publicados" link="/artigos" linkLabel="Ver todos os artigos"><CompactList items={latestItems} date /></EditorialBox>
  const inArticle = useInArticleAds(proseRef, html, pageAds, width, reader, adConfig.data?.inarticle ? adConfig.data : undefined)
  return (
    <article className="article">
      <div className="print-brand" aria-hidden="true"><b>LÓGOS &amp; HISTÓRIA</b><span>{reader ? publicUrl(article) : ''}</span></div>
      <header className="article-head shell">
        <Breadcrumbs items={[{ label: 'Artigos', to: '/artigos' }, article.theme?.category?.slug && { label: article.theme.category.name, to: `/artigos?categoria=${article.theme.category.slug}` }, article.theme?.slug && { label: article.theme.name, to: `/artigos?tema=${article.theme.slug}` }, { label: article.title, current: true }].filter(Boolean)} />
        <span className="eyebrow">{article.theme?.name} · ARTIGO Nº {pad(article.article_number)}</span>
        <h1>{article.title}</h1>
        <p>{article.excerpt}</p>
        <Link className="article-meta" to="/autor" aria-label={`Conheça o autor ${article.author}`}><div className="avatar" aria-hidden="true">WM</div><span><b>{article.author}</b><small>conhecer o autor</small></span></Link>
      </header>
      <AdSlot ad={plan['article-01']} className="ad-article-top" />
      <div className="article-layout shell ad-rails-host">
        {reader && <SideRails ads={pageAds} regions={ARTICLE_RAILS} page="article" content={words} />}
        <aside ref={sidebarRef} className="article-sidebar" aria-label="Apoio ao estudo">
          <StudyCard article={article} />
          <ArticleFacts facts={facts} />
          {reader && <ReadingTools article={article} scale={scale} setScale={setScale} />}
          <ArticleToc article={article} />
          {reader && <ContinueStudying article={article} />}
          {reader && <BookSideList books={article.books} />}
          {reader && latestBox}
          {reader && <SidebarAd ad={plan['article-05']} width={width} />}
        </aside>
        <div className="article-main">
          <div ref={proseRef} className="prose" style={{ '--prose-scale': scale }} dangerouslySetInnerHTML={html} />
          {inArticle.map(({ ad, host, count }) => createPortal(<AdSlot ad={ad} variant="inarticle" limit={count} />, host, ad.key))}
          <ArticleNotes notes={rich.notes} references={article.cited_references} />
          {article.references && <section className="article-references"><BookOpen /><div><small>FONTES E REFERÊNCIAS</small><p>{article.references}</p></div></section>}
          <BookShelf books={article.books} />
          <VideoSupport article={article} />
          <AdSlot ad={plan['article-06']} className="ad-article-end" />
          {(article.previous_article || article.next_article) && <nav className={`article-pager ${article.previous_article && article.next_article ? 'is-pair' : 'is-single'}`} aria-label="Navegação entre artigos do tema">{article.previous_article && <Link className="pager-prev" to={`/artigos/${article.previous_article.slug}`} rel="prev"><small><ArrowLeft size={14} aria-hidden="true" /> Artigo anterior · nº {pad(article.previous_article.article_number)}</small><b>{article.previous_article.title}</b></Link>}{article.next_article && <Link className="pager-next" to={`/artigos/${article.next_article.slug}`} rel="next"><small>Próximo artigo · nº {pad(article.next_article.article_number)} <ArrowRight size={14} aria-hidden="true" /></small><b>{article.next_article.title}</b></Link>}</nav>}
          {reader && latestBox && <div className="side-latest-mobile">{latestBox}</div>}
          {children}
        </div>
      </div>
    </article>
  )
}
