import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { post } from '../api'
import { ArticleCarousel, CardCarousel, CompactList, EditorialBox, ShortcutCard, useEditorial } from '../components/EditorialModules'
import shortcutAll from '../assets/home/atalho-todos-artigos.webp'
import shortcutSaved from '../assets/home/atalho-artigos-salvos.webp'
import { composeHome } from '../lib/editorial'
import HomeBooks, { useActiveBooks } from '../components/HomeBooks'
import HomeTimeline, { useTimelineSummary } from '../components/HomeTimeline'
import HomeGlossary, { usePublishedGlossary } from '../components/HomeGlossary'
import HomeDocuments, { usePublishedDocuments } from '../components/HomeDocuments'
import HomePeople, { usePublishedEvents, usePublishedPeople } from '../components/HomePeople'
import { AdSlot, SideRails, withGridAds, ArticleCard, CategoryTopic, ThemeCard, EmptyState, Reveal, SectionHeading, TrustNote } from '../components/Editorial'

const pad = value => String(value).padStart(2, '0')

/** Capa WebP responsiva (biblioteca de mídia) ou arte editorial de reserva. */
function Cover({ image, to, label, number, sizes = '(max-width: 760px) 100vw, 40vw' }) {
  return <Link className="feature-media" to={to} tabIndex={-1} aria-hidden="true">{image?.url
    ? <img src={image.url} srcSet={image.srcset || undefined} sizes={sizes} alt="" width={image.width || undefined} height={image.height || undefined} style={image.position ? { objectPosition: image.position } : undefined} loading="lazy" />
    : <span className="feature-art"><small>{label}</small>{number && <b>{number}</b>}<i /></span>}</Link>
}

function FeaturedArticle({ article, lead = false }) {
  const to = `/artigos/${article.slug}`
  return (
    <Reveal as="article" className={`feature-card${lead ? ' is-lead' : ''}`}>
      <Cover image={article.cover_image} to={to} label={article.theme?.category?.name} number={pad(article.article_number)} sizes={lead ? '(max-width: 1100px) 100vw, 700px' : undefined} />
      <div className="feature-body">
        <small className="feature-kicker">{article.theme?.category?.name} · artigo nº {pad(article.article_number)}</small>
        <h3><Link to={to}>{article.title}</Link></h3>
        {article.theme?.name && <span className="feature-theme">{article.theme.name}</span>}
        <p>{article.excerpt}</p>
        <div className="feature-foot"><span>Por {article.author} · {article.reading_time} min de leitura</span><Link className="button button-arrow" to={to}>Ler artigo completo <ArrowRight /></Link></div>
      </div>
    </Reveal>
  )
}

import { ErrorBlock, LoadingBlock } from '../components/DataState'
import { useResource } from '../hooks/useResource'
import { useAdPlan } from '../hooks/useAdPlan'
import { gridCols, layoutGrid } from '../lib/adPolicy'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { useHomeMotion } from '../hooks/useHomeMotion'

function Newsletter() {
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState({ type: '', message: '' })
  const submit = async event => {
    event.preventDefault()
    setStatus({ type: 'loading', message: 'Enviando…' })
    try {
      await post('/newsletter/', { email, consent: true })
      setEmail('')
      setStatus({ type: 'success', message: 'Inscrição confirmada. Obrigado!' })
    } catch {
      setStatus({ type: 'error', message: 'Não foi possível inscrever agora. Tente novamente.' })
    }
  }
  return (
    <Reveal as="section" className="newsletter shell">
      <div className="newsletter-copy"><span className="eyebrow">ACOMPANHE NOSSAS PUBLICAÇÕES</span><h2>Conhecimento que chega até você.</h2><p>Receba por e-mail nossos novos artigos de teologia, história e estudos bíblicos, assim que forem publicados.</p></div>
      <form onSubmit={submit} aria-label="Inscrição na newsletter">
        <label className="sr-only" htmlFor="newsletter-email">Seu e-mail</label>
        <input id="newsletter-email" type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="Seu endereço de e-mail" autoComplete="email" required />
        <button disabled={status.type === 'loading'}>{status.type === 'loading' ? 'Enviando…' : 'Quero receber'}</button>
        <small className="newsletter-perks">Gratuito. Sem spam. Cancele quando quiser.</small>
        <small>Ao assinar, você concorda com a <Link to="/privacidade">Política de Privacidade</Link>.</small>
        {status.message && <output className={status.type}>{status.message}</output>}
      </form>
    </Reveal>
  )
}

const NO_ADS = {}
const NO_LIST = []
const HOME_CATEGORIES = 4 // uma fileira na Home (modelo); as demais ficam em "Todas as categorias"
// Atalhos "Explore a biblioteca" (ilustrações do esboço aprovado, WebP no tamanho nativo).
const SHORTCUTS = [
  { title: 'Todos os artigos', text: 'Encontre estudos por título, categoria, tema ou palavra-chave.', to: '/artigos', cta: 'Acessar biblioteca', image: { url: shortcutAll, width: 237, height: 254 } },
  { title: 'Meus artigos salvos', text: 'Retome suas leituras e organize sua biblioteca pessoal.', to: '/minha-conta/artigos-salvos', cta: 'Acessar meus artigos', image: { url: shortcutSaved, width: 237, height: 254 } },
]

/**
 * Pré-visualização do modelo (PDF de 9 trechos): só existe no build do ensaio (VITE_HOME_DEMO=1), onde é a visão padrão
 * (?visualizacao=real mostra os dados reais). No build operacional, o ramo é eliminado e os dados e imagens demonstrativos não entram no pacote.
 */
const loadHomeModel = import.meta.env.VITE_HOME_DEMO === '1'
  ? () => Promise.all([import('../demo/homeModel'), import('../demo/HomeFutureModules')]).then(([model, future]) => ({ build: model.buildHomeModel, future: model.FUTURE_MODULES, Future: future.default }))
  : null
// 2º quadrado ao lado do home-06: só composição visual no ensaio (sem posição publicitária real; eliminado no build operacional).
const DEMO_SQUARE = import.meta.env.VITE_HOME_DEMO === '1' ? { key: 'ensaio-quadrado-2', format: '300x250', width: 300, min_height_desktop: 250, min_height_tablet: 250, min_height_mobile: 250 } : null
function useHomeModel() {
  const { search } = useLocation()
  const allowed = Boolean(loadHomeModel)
  // No ensaio (e só nele), a Home abre no modelo para a homologação visual; ?visualizacao=real mostra os dados reais.
  const enabled = allowed && new URLSearchParams(search).get('visualizacao') !== 'real'
  const [mod, setMod] = useState(null)
  useEffect(() => {
    if (!loadHomeModel || mod) return undefined
    let active = true
    loadHomeModel().then(value => { if (active) setMod(value) }, () => {})
    return () => { active = false }
  }, [mod])
  return { allowed, enabled, mod }
}
// Laterais por seção (a 1ª região, das globais, começa na publicação em destaque).
const sectionMark = selector => host => host.closest('main')?.querySelector(selector) || null
const HOME_RAILS = [
  { left: 'global-left', right: 'global-right' },
  { left: 'home-rail-topics-left', right: 'home-rail-topics-right', mark: sectionMark('.topics') },
  { left: 'home-rail-themes-left', right: 'home-rail-themes-right', mark: sectionMark('.home-themes') },
  { left: 'home-rail-recent-left', right: 'home-rail-recent-right', mark: sectionMark('.home-recent') },
  { left: 'home-rail-author-left', right: 'home-rail-author-right', mark: sectionMark('.author') },
]

function AuthorFeature() {
  return (
    <Reveal as="section" className="author shell">
      <div className="monogram" aria-hidden="true">WM</div>
      <div><span className="eyebrow">QUEM ESCREVE</span><h2>W. Martins</h2><p>Teólogo e especialista em História do Cristianismo e em História Antiga, Medieval e Contemporânea, com pós-graduação em Docência do Ensino Superior.</p><Link to="/autor">Conheça o autor, sua trajetória e método <ArrowRight /></Link></div>
    </Reveal>
  )
}

export default function HomePage() {
  const timeline = useTimelineSummary() // Linha do tempo: marcos publicados (seção oculta quando não houver)
  const glossary = usePublishedGlossary() // Glossário: conceitos publicados (seção oculta quando não houver)
  const documents = usePublishedDocuments() // Documentos históricos: publicados (seção oculta quando não houver)
  const events = usePublishedEvents() // Eventos históricos publicados (bloco oculto quando não houver)
  const people = usePublishedPeople() // Personagens históricos publicados (seção oculta quando não houver)
  const books = useActiveBooks() // vitrine da Bibliografia: só livros reais ativos (oculta quando não houver)
  const editorial = useEditorial(18) // uma requisição: últimos publicados + mais lidos (sem o corpo dos artigos)
  const categoriesRes = useResource('/categories/')
  const themesRes = useResource('/themes/') // coleções do carrossel "Explore por tema" (mesmo endpoint da página Temas)
  const preview = useHomeModel()
  useDocumentMeta({
    title: 'Logos & História',
    description: 'Teologia e história com rigor, clareza e contexto. Artigos, temas e aulas por W. Martins.',
    schema: { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Logos & História', url: window.location.origin, description: 'Portal editorial dedicado à teologia e à história.', inLanguage: 'pt-BR' },
  })
  const homeRes = useResource('/home/')
  const home = homeRes.data
  const ads = (homeRes.status === 'success' && home?.ads) || NO_ADS // sem anúncios enquanto carrega ou em erro
  const heroRef = useRef(null)
  const mainRef = useRef(null)
  useHomeMotion(mainRef) // entradas em cascata ao rolar (respeita prefers-reduced-motion)
  const categories = categoriesRes.status === 'success' && Array.isArray(categoriesRes.data) ? categoriesRes.data : NO_LIST
  const themeList = useMemo(() => (themesRes.data?.results || (Array.isArray(themesRes.data) ? themesRes.data : NO_LIST)).filter(theme => theme.article_count > 0), [themesRes.data])
  const model = useMemo(() => (preview.enabled && preview.mod && home ? preview.mod.build({ featured: home.featured, latest: editorial.latest, mostRead: editorial.mostRead, themes: themeList }) : null), [preview.enabled, preview.mod, home, editorial.latest, editorial.mostRead, themeList])
  const featured = model?.featured || home?.featured
  const composed = model?.composed || composeHome({ featured: home?.featured, latest: editorial.latest, mostRead: editorial.mostRead })
  const themes = model?.themes || themeList
  const recent = composed.recent
  const discover = model?.discover || categories.slice(0, 3).map(category => ({ href: `/artigos?categoria=${category.slug}`, kicker: 'Áreas de conhecimento', title: category.name, cover_image: null }))
  const featuredThemes = model?.featuredThemes || themeList.slice(0, 3)
  const editorialReady = homeRes.status === 'success' && editorial.status === 'success'
  // Política de densidade compartilhada: dispositivo, conteúdo mínimo, prioridade e limite por página.
  const { plan, width } = useAdPlan(ads, { 'home-05': categories.length, 'home-06': themes.length, 'home-07': recent.length }, { page: 'home' })
  // Abaixo do carrossel de temas: home-06 (300 × 250) e, só no ensaio, um 2º quadrado de composição (ainda sem posição
  // cadastrada no backend); a faixa home-02 continua logo abaixo, como antes.
  const themeAds = themes.length && plan['home-06'] ? [plan['home-06'], DEMO_SQUARE].filter(Boolean) : NO_LIST
  const recentAds = layoutGrid(recent.length, [{ ad: plan['home-07'], after: 2, kind: 'cell' }], gridCols(width))

  // A Hero ocupa a altura útil da primeira tela: viewport menos a altura real do cabeçalho.
  useEffect(() => {
    const header = document.querySelector('.site-header')
    const hero = heroRef.current
    if (!header || !hero) return undefined
    const apply = () => hero.style.setProperty('--header-h', `${header.offsetHeight}px`)
    apply()
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', apply); return () => window.removeEventListener('resize', apply) }
    const observer = new ResizeObserver(apply)
    observer.observe(header)
    return () => observer.disconnect()
  }, [])
  const scrollToNext = () => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    heroRef.current?.nextElementSibling?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <main id="conteudo" ref={mainRef} tabIndex="-1" className={model ? 'home-model' : undefined}>
      {loadHomeModel && preview.allowed && <div className="model-pill" role="note">{model
        ? <><b title="Conteúdo demonstrativo com as imagens do esboço; existe só no ensaio; nada foi gravado.">Modelo · demonstração</b><Link to="/?visualizacao=real">Ver dados reais</Link></>
        : <><b>Dados reais</b><Link to="/">Ver modelo</Link></>}</div>}
      <section className="hero hero-v2" ref={heroRef}>
        {/* Imagem cinematográfica em largura total, atrás do conteúdo; textos e botões continuam no container global. */}
        <motion.div className="hero-bg" aria-hidden="true" initial={{ opacity: 0, scale: .985 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: .8, delay: .08, ease: [.22, 1, .36, 1] }}>
          <img src="/hero/hero-1600.webp" srcSet="/hero/hero-640.webp 640w, /hero/hero-1024.webp 1024w, /hero/hero-1600.webp 1600w, /hero/hero-1815.webp 1815w" sizes="100vw" alt="" width="1815" height="866" fetchPriority="high" decoding="async" />
        </motion.div>
        <div className="hero-noise" aria-hidden="true" /><div className="hero-glow" aria-hidden="true" />
        <div className="shell hero-grid">
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .65, ease: [.22, 1, .36, 1] }}>
            <span className="eyebrow">TEOLOGIA · HISTÓRIA · CULTURA</span>
            <h1>Compreender o passado.<br /><em>Discernir o presente.</em></h1>
            <p>Pesquisa histórica e reflexão teológica em uma biblioteca construída para quem deseja ir além da superfície.</p>
            <div className="hero-actions"><Link className="button button-arrow" to="/artigos">Explorar biblioteca <ArrowRight /></Link><Link className="text-link" to="/sobre">Conheça o projeto</Link></div>
            <TrustNote />
          </motion.div>
        </div>
        <button type="button" className="hero-scroll" onClick={scrollToNext} aria-label="Role para explorar: ir para a próxima seção"><span>ROLE PARA EXPLORAR</span><ChevronDown size={18} strokeWidth={1.6} aria-hidden="true" /></button>
      </section>

      <div className="shell ad-rails-host ad-rails-zero"><SideRails ads={ads} regions={HOME_RAILS} page="home" /></div>
      <AdSlot ad={plan['home-04']} className="ad-after-hero" />
      <section className="shell section home-featured home-editorial">
        {homeRes.status === 'loading' && <LoadingBlock />}{homeRes.status === 'error' && <ErrorBlock onRetry={homeRes.retry} />}
        {homeRes.status === 'success' && !featured && <EmptyState title="Nenhum artigo publicado ainda">Os novos estudos aparecerão aqui assim que forem publicados.</EmptyState>}
        {featured && <div className="ed-grid">
          {/* Cabeçalhos em linha compartilhada: o destaque e o carrossel começam na mesma altura. */}
          <div className="ed-head ed-head-main"><SectionHeading eyebrow="SELEÇÃO EDITORIAL" title="Publicação em destaque" link="/artigos" /></div>
          {editorialReady && composed.carousel.length > 0 && <div className="ed-head ed-head-side"><h3 className="ed-box-title ed-title-carousel" id="ed-carousel-title">Estudos selecionados</h3></div>}
          <div className="ed-main">
            <FeaturedArticle article={featured} lead />
            {composed.complement.length > 0 && <div className="ed-complement">
              <h3 className="ed-box-title">Também na biblioteca</h3>
              <div className="acard-grid">{composed.complement.slice(0, 2).map((article, index) => <ArticleCard key={article.id} article={article} index={index} action={article.demo ? false : undefined} />)}</div>
              {composed.complement.length > 2 && <>
                <div className="ed-strip"><b>Descubra novos conhecimentos</b><Link to="/categorias">Explorar categorias <ArrowRight size={15} aria-hidden="true" /></Link></div>
                <div className="acard-grid">{composed.complement.slice(2).map((article, index) => <ArticleCard key={article.id} article={article} index={index + 2} action={article.demo ? false : undefined} />)}</div>
              </>}
            </div>}
          </div>
          {editorialReady && (composed.carousel.length > 0 || composed.latest.length > 0 || composed.mostRead.length > 0) && <aside className="ed-side" aria-label="Estudos selecionados e publicações recentes">
            <ArticleCarousel items={composed.carousel} labelledBy="ed-carousel-title" autoplay={6500} />
            {composed.latest.length > 0 && <EditorialBox title="Últimos artigos publicados" link="/artigos" linkLabel="Ver todos os artigos"><CompactList items={composed.latest} date /></EditorialBox>}
            {composed.mostRead.length > 0 && <EditorialBox title="Mais lidos" link="/artigos?ordem=lidos" linkLabel="Ver os mais lidos"><CompactList items={composed.mostRead} numbered date /></EditorialBox>}
          </aside>}
        </div>}
      </section>
      <AdSlot ad={plan['home-01']} />

      <section className="topics">
        <div className="shell section"><SectionHeading eyebrow="ROTAS DE CONHECIMENTO" title="Explore por categoria" description="Descubra diferentes caminhos para aprofundar seus conhecimentos." link="/categorias" linkLabel="Todas as categorias" />
          {categoriesRes.status === 'loading' && <LoadingBlock />}{categoriesRes.status === 'error' && <ErrorBlock onRetry={categoriesRes.retry} />}{categoriesRes.status === 'success' && !categoriesRes.data.length && <EmptyState title="Nenhuma categoria cadastrada" />}{categoriesRes.status === 'success' && <div className="cat-grid">{categories.slice(0, HOME_CATEGORIES).map(category => <CategoryTopic category={category} key={category.slug} />)}</div>}
          <div className="lib-shortcuts">
            <h3 className="ed-box-title">Explore a biblioteca</h3>
            <div className="shortcut-grid">{SHORTCUTS.map(item => <ShortcutCard key={item.to} {...item} />)}</div>
          </div>
        </div>
      </section>
      <AdSlot ad={plan['home-05']} className="ad-after-topics" />

      {(themesRes.status === 'loading' || themes.length > 0) && <section className="shell section home-themes">
        <SectionHeading eyebrow="APROFUNDE SEUS ESTUDOS" title="Explore por tema" description="Coleções de artigos para aprofundar o conhecimento, em uma sequência organizada." link="/temas" linkLabel="Todos os temas" />
        {themesRes.status === 'loading' && !model && <LoadingBlock />}
        {themes.length > 0 && <CardCarousel className="home-theme-carousel" items={themes} label="Coleções temáticas" autoplay={7000} loop renderItem={theme => <ThemeCard theme={theme} />} />}
        {/* Blocos quadrados lado a lado abaixo do carrossel. */}
        {themeAds.length > 0 && <div className="theme-ads">{themeAds.map(ad => <AdSlot key={ad.key} ad={ad} variant="cell" />)}</div>}
      </section>}
      <AdSlot ad={plan['home-02']} />

      {editorialReady && (recent.length > 0 || discover.length > 0 || featuredThemes.length > 0) && <section className="shell section home-recent">
        {recent.length > 0 && <><SectionHeading eyebrow="MAIS RECENTES" title="Novos na biblioteca" description="Outros estudos publicados recentemente." link="/artigos" /><div className="acard-grid">{withGridAds(recent, (article, index) => <ArticleCard article={article} index={index} action={article.demo ? false : undefined} />, recentAds)}</div><div className="home-more"><Link className="home-more-link" to="/artigos">Explorar biblioteca completa <ArrowRight /></Link></div></>}
        {(discover.length > 0 || featuredThemes.length > 0) && <div className={`home-discover${discover.length && featuredThemes.length ? '' : ' is-single'}`}>
          {discover.length > 0 && <EditorialBox title="Descubra outros estudos"><CompactList items={discover} kind="link" /></EditorialBox>}
          {featuredThemes.length > 0 && <EditorialBox title="Temas em destaque" link="/temas" linkLabel="Todos os temas"><CompactList items={featuredThemes} kind="theme" /></EditorialBox>}
        </div>}
      </section>}
      {preview.mod ? <preview.mod.Future data={preview.mod.future} realBooks={books} realPeople={people} realEvents={events} realTimeline={timeline} realGlossary={glossary} realDocuments={documents} /> : <><HomePeople people={people} events={events} /><HomeTimeline summary={timeline} /><HomeGlossary data={glossary} /><HomeDocuments data={documents} /><HomeBooks books={books} /></>}
      {editorialReady && recent.length > 0 && <AdSlot ad={plan['home-03']} />}
      <AuthorFeature /><AdSlot ad={plan['home-08']} className="ad-before-newsletter" /><Newsletter />
    </main>
  )
}
