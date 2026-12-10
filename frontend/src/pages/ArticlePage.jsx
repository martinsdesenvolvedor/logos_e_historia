import { useEffect, useMemo, useState } from 'react'
import { MessageCircle, Send } from 'lucide-react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Pager } from '../components/Pager'
import { readPage } from '../lib/pagination'
import { get, post, sessionMarker } from '../api'
import { useAuth } from '../context/AuthContext'
import { ErrorBlock } from '../components/DataState'
import { useResource } from '../hooks/useResource'
import { EmptyState } from '../components/Editorial'
import { ArticleContent } from '../components/ArticleContent'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { effectiveSeo } from '../lib/seo'

function useValidatedView(article, setArticle) {
  useEffect(() => {
    if (!article?.slug) return undefined
    let timeReached = false; let progressReached = false; let sent = false
    const visitorKey = 'logos-visitor-id'
    let visitorId = localStorage.getItem(visitorKey)
    if (!visitorId) { visitorId = crypto.randomUUID(); localStorage.setItem(visitorKey, visitorId) }
    const send = async () => {
      if (sent || !timeReached || !progressReached) return
      sent = true
      try { const data = await post(`/articles/${article.slug}/register-view/`, { visitor_id: visitorId }); setArticle(current => ({ ...current, views: data.views })) } catch { sent = false }
    }
    const timer = window.setTimeout(() => { timeReached = true; send() }, 10000)
    const onScroll = () => { const prose = document.querySelector('.prose'); if (!prose) return; const consumed = window.scrollY + window.innerHeight - prose.offsetTop; progressReached = consumed >= prose.scrollHeight * .25; send() }
    window.addEventListener('scroll', onScroll, { passive: true }); onScroll()
    return () => { window.clearTimeout(timer); window.removeEventListener('scroll', onScroll) }
  }, [article?.slug, setArticle])
}

function Comments({ article }) {
  const { user } = useAuth(); const [comments, setComments] = useState([]); const [status, setStatus] = useState({ type: '', message: '' }); const [replyTo, setReplyTo] = useState(null); const [loadError, setLoadError] = useState('')
  const [searchParams, setSearchParams] = useSearchParams(); const page = readPage(searchParams.get('comentarios')); const [meta, setMeta] = useState({ count: 0, contributions: 0 })
  const setPage = value => { const next = new URLSearchParams(searchParams); value > 1 ? next.set('comentarios', value) : next.delete('comentarios'); setSearchParams(next, { preventScrollReset: true }); document.getElementById('comments-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const loadComments = () => {
    setLoadError('')
    return get(`/articles/${article.slug}/comments/?page=${page}`).then(data => { setComments(data.results ?? data); setMeta({ count: data.count ?? 0, contributions: data.contributions ?? 0 }) }).catch(error => error?.status === 404 && page > 1 ? setPage(1) : setLoadError('Não foi possível carregar os comentários. Se o site acabou de ser atualizado, aplique as migrações do banco e tente novamente.'))
  }
  useEffect(() => { if (article.allow_comments) loadComments() }, [article.allow_comments, article.slug, page]) // eslint-disable-line react-hooks/exhaustive-deps
  const location = useLocation()
  const backHere = location.pathname + location.search + '#comments-title'
  useEffect(() => { // volta do login: leva à seção Comentários (a rolagem padrão vai ao topo)
    if (location.hash !== '#comments-title' || !article.allow_comments) return
    const timer = window.setTimeout(() => document.getElementById('comments-title')?.scrollIntoView({ block: 'start' }), 450)
    return () => window.clearTimeout(timer)
  }, [location.key, article.allow_comments]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!article.allow_comments) return null
  const draft = {
    key: parentId => `logos-comment-draft:${article.slug}:${parentId || 0}`,
    get(parentId) { try { return sessionStorage.getItem(this.key(parentId)) || '' } catch { return '' } },
    set(parentId, text) { try { sessionStorage.setItem(this.key(parentId), text) } catch { /* indisponível */ } },
    clear(parentId) { try { sessionStorage.removeItem(this.key(parentId)) } catch { /* indisponível */ } },
  }
  const submit = async (event, parentId = null) => {
    event.preventDefault()
    const form = event.currentTarget
    const content = form.elements.content.value.trim()
    if (!content) { setStatus({ type: 'error', message: 'Escreva seu comentário antes de enviar.' }); return }
    setStatus({ type: 'loading', message: 'Enviando comentário…' })
    try {
      await post(`/articles/${article.slug}/comments/`, { content, parent_id: parentId })
      form.reset()
      draft.clear(parentId)
      setReplyTo(null)
      setStatus({ type: 'success', message: `${parentId ? 'Resposta enviada' : 'Comentário enviado'} com sucesso! O conteúdo será publicado após a moderação.` })
    } catch (error) {
      if (error.status === 401 && !sessionMarker.get()) { // sessão realmente inválida: guarda o texto, sem reenviar, e pede nova entrada
        draft.set(parentId, content); setReplyTo(null)
        setStatus({ type: 'error', message: 'Sua sessão não é mais válida (talvez tenha sido encerrada em outro dispositivo). Entre novamente: o texto que você escreveu foi guardado e nada foi enviado.' })
        return
      }
      const message = error.userMessage && !error.userMessage.includes('Cannot read properties') ? error.userMessage : 'Não foi possível enviar seu comentário agora. Atualize a página e tente novamente.'
      setStatus({ type: 'error', message })
    }
  }
  const publishedCount = meta.contributions
  const renderComment = (comment, isReply = false, rootId = comment.id) => <div className={isReply ? 'comment-reply' : 'comment-thread'} key={comment.id}><article className="comment"><div aria-hidden="true">{initials(comment.author)}</div><div><header><b>{comment.author}</b><time dateTime={comment.created_at}>{new Date(comment.created_at).toLocaleDateString('pt-BR')}</time></header><p>{comment.content}</p>{user && <button className="reply-button" type="button" onClick={() => { setReplyTo(replyTo === comment.id ? null : { id: comment.id, rootId, author: comment.author }); setStatus({ type: '', message: '' }) }}>Responder</button>}</div></article>{replyTo?.id === comment.id && <form className="reply-form" onSubmit={event => submit(event, rootId)}><label htmlFor={`reply-${comment.id}`}>Respondendo a <b>{comment.author}</b></label><textarea id={`reply-${comment.id}`} name="content" rows="3" defaultValue={draft.get(rootId)} onInput={event => draft.set(rootId, event.target.value)} maxLength="2000" autoFocus placeholder={`Escreva uma resposta para ${comment.author}…`} required /><div><button type="button" onClick={() => setReplyTo(null)}>Cancelar</button><button className="button" disabled={status.type === 'loading'}><Send size={15} /> {status.type === 'loading' ? 'Enviando…' : 'Responder'}</button></div></form>}{!isReply && comment.replies?.length > 0 && <div className="comment-replies">{comment.replies.map(reply => renderComment(reply, true, comment.id))}</div>}</div>
  return <section className="comments shell" aria-labelledby="comments-title"><div className="comments-heading"><span><MessageCircle /></span><div><small>CONVERSA</small><h2 id="comments-title">Comentários</h2><p>{publishedCount} {publishedCount === 1 ? 'contribuição publicada' : 'contribuições publicadas'}</p></div></div>{loadError && <div className="comments-load-error" role="alert"><span>{loadError}</span><button type="button" onClick={loadComments}>Tentar novamente</button></div>}<div className="comment-list">{comments.map(comment => renderComment(comment))}</div><Pager page={page} count={meta.count} pageSize={20} onPage={setPage} noun={['comentário', 'comentários']} label="Paginação dos comentários" />{status.message && replyTo && <output className={`comment-feedback ${status.type}`} role="status">{status.message}</output>}{user ? <form className="comment-form" onSubmit={event => submit(event)}><label htmlFor="comment-content">{user.name?.trim() ? <>Participe da conversa como <b>{user.name.trim()}</b></> : 'Participe da conversa com sua conta'}</label><textarea id="comment-content" name="content" rows="5" defaultValue={draft.get(0)} onInput={event => draft.set(0, event.target.value)} maxLength="2000" placeholder="Escreva um comentário respeitoso e relacionado ao artigo…" required /><div><small>Comentários e respostas passam por moderação antes de aparecer.</small><button className="button" disabled={status.type === 'loading'}><Send size={16} /> {status.type === 'loading' ? 'Enviando…' : 'Enviar comentário'}</button></div>{status.message && !replyTo && <output className={status.type} role="status">{status.message}</output>}</form> : <div className="comment-auth"><LockMessage /><div><h3>Entre para participar</h3><p>Crie uma conta gratuita ou entre com seu e-mail para comentar e responder às conversas.</p>{status.message && <output className={status.type} role="status">{status.message}</output>}<div><Link className="button" to="/entrar" state={{ from: backHere }}>Entrar</Link><Link to="/cadastro" state={{ from: backHere }}>Criar conta</Link></div></div></div>}</section>
}

function LockMessage(){return <span className="comment-lock" aria-hidden="true"><MessageCircle /></span>}

const initials = name => { const w = (name || '').replace(/\[[^\]]*\]/g, '').trim().split(/\s+/).filter(Boolean); return ((w[0]?.[0] || '') + (w.length > 1 ? w[w.length - 1][0] : w[0]?.[1] || '')).toUpperCase() }

export default function ArticlePage() {
  const { slug } = useParams()
  const resource = useResource(`/articles/${slug}/`)
  const [article, setArticle] = useState(null)
  // O contador de visualizações atualiza o artigo localmente; o conteúdo vem sempre da API (sem dados demonstrativos).
  useEffect(() => { setArticle(resource.status === 'success' ? resource.data : null) }, [resource.status, resource.data])
  const schema = useMemo(() => article ? { '@context': 'https://schema.org', '@type': 'Article', headline: article.seo_title || article.title, description: article.seo_description || article.excerpt, datePublished: article.published_at, dateModified: article.updated_at || article.published_at, inLanguage: 'pt-BR', author: { '@type': 'Person', name: article.author, url: `${window.location.origin}/autor` }, publisher: { '@type': 'Organization', name: 'Logos & História', logo: { '@type': 'ImageObject', url: `${window.location.origin}/logo.png` } }, mainEntityOfPage: `${window.location.origin}/artigos/${article.slug}` } : null, [article])
  const seo = useMemo(() => (article ? effectiveSeo(article) : null), [article])
  useDocumentMeta({ title: seo?.title || 'Artigo', description: seo?.description || 'Artigo do Logos & História.', canonical: seo?.canonical, type: 'article', image: article?.cover || '/banner.png', schema })
  useValidatedView(article, setArticle)
  if (resource.status === 'loading' || (resource.status === 'success' && !article)) return <main id="conteudo" tabIndex="-1" className="page shell"><div className="article-skeleton" role="status" aria-busy="true" aria-label="Carregando artigo" /></main>
  if (resource.status === 'error' && resource.error?.status === 404) return <main id="conteudo" tabIndex="-1" className="page shell"><EmptyState title="Artigo não encontrado">O conteúdo pode ter sido movido ou ainda não está publicado.</EmptyState></main>
  if (resource.status === 'error') return <main id="conteudo" tabIndex="-1" className="page shell"><ErrorBlock onRetry={resource.retry} title="Não foi possível carregar o artigo" /></main>
  return <main id="conteudo" tabIndex="-1"><ArticleContent article={article} reader><Comments article={article} /></ArticleContent></main>
}
