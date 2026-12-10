import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, Check, Copy, Eye, EyeOff, ExternalLink, Globe, History, ImageIcon, Loader2, Save, Trash2 } from 'lucide-react'
import { api, AdminError } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { ArticleContent } from '../../components/ArticleContent'
import { MediaPicker } from '../MediaPicker'
import { ArticleBooks } from '../ArticleBooks'
import { OFFICIAL_ORIGIN, SEO_DESCRIPTION_MAX, SEO_TITLE_MAX, articlePublicUrl, effectiveSeo, isProductionHost } from '../../lib/seo'
import { Badge, Card, ConfirmDialog, Failure, Field, Loading, Modal, Notice, PageHeader, STATUS_LABELS, fmtDateTime, statusTone, useToast, useUnsaved } from '../ui'

const RichEditor = lazy(() => import('../editor/RichEditor'))

const EMPTY = { theme: '', article_number: '', title: '', slug: '', subtitle: '', excerpt: '', content: '', cover_asset: null, cover_alt: '', cover_credit: '', author: 'W. Martins', featured: false, allow_comments: true, seo_title: '', seo_description: '', canonical_url: '', tags: '', youtube_url: '', video_duration: '', youtube_season: '', youtube_episode: '', references: '' }
const FIELDS = Object.keys(EMPTY)
const AUTOSAVE_MS = 5000
const textLength = html => (html || '').replace(/<[^>]+>/g, '').replace(/\s+/g, '').length
const toForm = data => Object.fromEntries(FIELDS.map(key => [key, data[key] === null || data[key] === undefined ? EMPTY[key] : data[key]]))
const toNumber = value => (value === '' || value === null || value === undefined ? null : Number(value))
const toPayload = form => ({ ...form, theme: Number(form.theme), article_number: toNumber(form.article_number), youtube_season: toNumber(form.youtube_season), youtube_episode: toNumber(form.youtube_episode), cover_asset: form.cover_asset ?? null })
const draftKey = id => `logos-admin-draft:${id || 'new'}`

function fieldErrorsOf(error) {
  if (!(error instanceof AdminError)) return {}
  return Object.fromEntries(Object.entries(error.data || {}).filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, value.join(' ')]))
}

/** Prévia do endereço público definitivo. O endereço só é "confirmado" quando é o que o servidor já gravou. */
function UrlPreview({ slug, savedSlug, published }) {
  const [copied, setCopied] = useState('')
  const typed = slug.trim()
  const confirmed = Boolean(savedSlug) && (typed === savedSlug || !typed)
  const shown = typed || savedSlug || ''
  const url = articlePublicUrl(shown)
  const local = !isProductionHost(window.location.hostname)
  const copy = async () => {
    let ok = false
    try { await navigator.clipboard.writeText(url); ok = true } catch {
      const area = document.createElement('textarea'); area.value = url; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0'
      document.body.appendChild(area); area.select(); ok = document.execCommand('copy'); area.remove()
    }
    setCopied(ok ? 'Endereço copiado.' : 'Não foi possível copiar.')
    window.setTimeout(() => setCopied(''), 2500)
  }
  return (
    <div className="adm-urlprev" aria-live="polite">
      <small className="adm-urlprev-label">Endereço público previsto</small>
      {url ? <>
        <code className="adm-urlprev-url" data-testid="url-preview">{url}</code>
        <p className="adm-urlprev-state">
          {!confirmed ? 'Ainda não confirmado: o servidor valida este endereço ao salvar (não pode repetir o de outro artigo).' : published ? 'Artigo publicado: este endereço já está no ar.' : 'Rascunho: o endereço só ficará disponível ao público depois da publicação.'}
        </p>
        <div className="adm-urlprev-actions">
          <button type="button" className="adm-btn adm-btn-ghost" onClick={copy}>{copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />} Copiar endereço</button>
          <span role="status" className="adm-urlprev-copied">{copied}</span>
        </div>
        {local && <p className="adm-urlprev-local">Este ambiente é de homologação ({window.location.origin}): o endereço acima é o do site oficial, não o desta tela.</p>}
      </> : <p className="adm-urlprev-state">O endereço será gerado a partir do título quando o artigo for salvo pela primeira vez.</p>}
    </div>
  )
}

export default function ArticleEditorPage() {
  const { id: routeId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { can, lock, unlockTick } = useAdmin()
  const { setUnsaved } = useUnsaved()

  const [load, setLoad] = useState({ status: routeId ? 'loading' : 'ready', error: null })
  const [themes, setThemes] = useState([])
  const [article, setArticle] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [version, setVersion] = useState(0) // incrementa a cada alteração do usuário
  const [editorKey, setEditorKey] = useState(0)
  const [save, setSave] = useState({ kind: 'idle', message: '' })
  const [errors, setErrors] = useState({})
  const [conflict, setConflict] = useState(null)
  const [dialog, setDialog] = useState(null) // 'save-published' | 'publish' | 'unpublish' | 'preview' | 'revisions' | 'cover'
  const [busy, setBusy] = useState(false)
  const [backup, setBackup] = useState(null)
  const [legacyWarning, setLegacyWarning] = useState(false)
  const [numberHint, setNumberHint] = useState('')
  const [coverUrl, setCoverUrl] = useState('')

  const idRef = useRef(routeId ? Number(routeId) : null)
  const updatedAt = useRef(null)
  const snapshot = useRef(JSON.stringify(EMPTY))
  const saving = useRef(false)
  const numberTouched = useRef(false)
  const loadedHtml = useRef('')

  const published = article?.status === 'published'
  const canWrite = idRef.current ? can('articles.change_article') : can('articles.add_article')
  const dirty = useMemo(() => JSON.stringify(form) !== snapshot.current, [form, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const theme = themes.find(item => String(item.id) === String(form.theme))

  // ---------- carregamento ----------
  const loadArticle = useCallback(async () => {
    if (!routeId) return
    setLoad({ status: 'loading', error: null })
    try {
      const data = await api.get(`/articles/${routeId}/`)
      idRef.current = data.id
      updatedAt.current = data.updated_at
      const next = toForm(data)
      snapshot.current = JSON.stringify(next)
      loadedHtml.current = data.content
      setArticle(data); setForm(next); setCoverUrl(data.cover?.url || ''); setEditorKey(k => k + 1); setLoad({ status: 'ready', error: null })
      const raw = localStorage.getItem(draftKey(data.id))
      if (raw) {
        try {
          const saved = JSON.parse(raw)
          if (saved?.form && JSON.stringify(saved.form) !== snapshot.current && new Date(saved.savedAt) > new Date(data.updated_at)) setBackup(saved)
        } catch { localStorage.removeItem(draftKey(data.id)) }
      }
    } catch (error) { setLoad({ status: 'error', error }) }
  }, [routeId])

  useEffect(() => { loadArticle() }, [loadArticle])
  useEffect(() => {
    api.get('/themes/?page_size=100').then(data => setThemes(data.results ?? data)).catch(() => {})
    if (!routeId) {
      const raw = localStorage.getItem(draftKey(null))
      if (raw) { try { const saved = JSON.parse(raw); if (saved?.form && (saved.form.title || textLength(saved.form.content))) setBackup(saved) } catch { localStorage.removeItem(draftKey(null)) } }
    }
  }, [routeId])

  // ---------- edição ----------
  const change = useCallback((key, value) => { setForm(current => ({ ...current, [key]: value })); setVersion(v => v + 1); setErrors(current => ({ ...current, [key]: undefined })) }, [])
  const onContent = useCallback(html => change('content', html), [change])

  // sugestão do próximo número ao escolher o tema (editável; nunca sobrescreve o que foi digitado)
  useEffect(() => {
    if (!form.theme) { setNumberHint(''); return }
    api.get(`/articles/next-number/?theme=${form.theme}`).then(data => {
      setNumberHint(`Próximo número disponível neste tema: ${data.next}.`)
      if (!idRef.current && !numberTouched.current) setForm(current => (current.article_number === data.next ? current : { ...current, article_number: data.next }))
    }).catch(() => setNumberHint(''))
  }, [form.theme])

  // cópia local de recuperação + proteção contra saída
  useEffect(() => {
    if (!dirty) return undefined
    const timer = window.setTimeout(() => { try { localStorage.setItem(draftKey(idRef.current), JSON.stringify({ savedAt: new Date().toISOString(), form })) } catch { /* armazenamento cheio */ } }, 800)
    return () => window.clearTimeout(timer)
  }, [form, dirty])
  useEffect(() => { setUnsaved(dirty || save.kind === 'saving'); return () => setUnsaved(false) }, [dirty, save.kind, setUnsaved])

  // ---------- salvamento ----------
  const persist = useCallback(async ({ background = false, confirmPublic = false } = {}) => {
    if (saving.current || !canWrite) return null
    if (!form.theme || !form.title.trim()) { if (!background) { setErrors({ theme: form.theme ? undefined : 'Escolha o tema.', title: form.title.trim() ? undefined : 'Informe o título.' }); setSave({ kind: 'error', message: 'Preencha tema e título para salvar.' }) } return null }
    saving.current = true
    setSave({ kind: 'saving', message: '' })
    const sent = JSON.stringify(form)
    try {
      let data
      if (!idRef.current) data = await api.post('/articles/', toPayload(form), { background })
      else data = await api.patch(`/articles/${idRef.current}/`, { ...toPayload(form), ...(updatedAt.current ? { expected_updated_at: updatedAt.current } : {}) }, { background, confirmPublic })
      const wasNew = !idRef.current
      idRef.current = data.id
      updatedAt.current = data.updated_at
      const saved = { ...toForm(data), content: JSON.parse(sent).content } // mantém o HTML do editor (o servidor devolve a versão sanitizada)
      snapshot.current = JSON.stringify(saved)
      setArticle(data)
      setCoverUrl(data.cover?.url || '')
      setForm(current => (JSON.stringify(current) === sent ? saved : current))
      localStorage.removeItem(draftKey(wasNew ? null : data.id))
      if (wasNew) window.history.replaceState(window.history.state, '', `/painel-admin/artigos/${data.id}/editar`) // sem remontar: mantém foco e cursor
      setErrors({}); setConflict(null)
      setSave({ kind: 'saved', message: data.status === 'published' ? 'Alterações salvas.' : 'Rascunho salvo.' })
      return data
    } catch (error) {
      if (error.code === 'edit_conflict') { setConflict(error); setSave({ kind: 'error', message: 'Conflito de edição.' }) }
      else if (error.code === 'confirmation_required') { setDialog('save-published'); setSave({ kind: 'dirty', message: '' }) }
      else { setErrors(fieldErrorsOf(error)); setSave({ kind: 'error', message: error.message }) }
      return null
    } finally { saving.current = false; setVersion(v => v + 1) }
  }, [form, canWrite])

  // autosave: somente rascunhos, 5 s após a última alteração, sem renovar a autorização administrativa
  useEffect(() => {
    if (!dirty) return undefined
    setSave(current => (current.kind === 'saving' ? current : { kind: 'dirty', message: '' }))
    if (published || lock || !canWrite || conflict || dialog) return undefined
    const timer = window.setTimeout(() => { if (form.theme && form.title.trim()) persist({ background: true }) }, AUTOSAVE_MS)
    return () => window.clearTimeout(timer)
  }, [version, dirty, published, lock, canWrite, conflict, dialog]) // eslint-disable-line react-hooks/exhaustive-deps

  // após reautenticar, tenta salvar de novo o que ficou pendente
  useEffect(() => { if (unlockTick > 0 && dirty && !published) persist({ background: false }) }, [unlockTick]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveManual = () => { if (published) setDialog('save-published'); else persist({ background: false }).then(data => data && toast('Rascunho salvo.')) }
  const confirmSavePublished = async () => { setBusy(true); const data = await persist({ confirmPublic: true }); setBusy(false); if (data) { setDialog(null); toast('Conteúdo público atualizado.') } else if (!conflict) setDialog(null) }

  const publishing = useRef(false)
  const doPublish = async () => {
    if (publishing.current) return // evita publicação duplicada por cliques repetidos
    publishing.current = true
    setBusy(true)
    try {
      if (dirty || !idRef.current) { const data = await persist({ background: false }); if (!data) { setDialog(null); setBusy(false); publishing.current = false; return } }
      const data = await api.post(`/articles/${idRef.current}/publish/`)
      updatedAt.current = data.updated_at; setArticle(data); setDialog(null)
      // só depois da confirmação do servidor: mostra o sucesso e abre o artigo publicado (endereço devolvido pelo servidor)
      const target = data.public_url
      toast(target ? 'Artigo publicado. Abrindo o artigo…' : 'Artigo publicado.')
      if (target) window.setTimeout(() => navigate(target), 1100)
      else publishing.current = false
    } catch (error) { toast(error.message, 'error'); setDialog(null); publishing.current = false } finally { setBusy(false) }
  }
  const doUnpublish = async () => {
    setBusy(true)
    try { const data = await api.post(`/articles/${idRef.current}/unpublish/`); updatedAt.current = data.updated_at; setArticle(data); toast('Artigo despublicado. Voltou para rascunho.'); setDialog(null) } catch (error) { toast(error.message, 'error'); setDialog(null) } finally { setBusy(false) }
  }

  const reloadFromServer = async () => { setConflict(null); localStorage.removeItem(draftKey(idRef.current)); await loadArticle(); setSave({ kind: 'idle', message: '' }) }
  const overwrite = () => { updatedAt.current = conflict.data.current_updated_at; setConflict(null); persist({ background: false, confirmPublic: published }) }
  const restoreBackup = () => { setForm({ ...EMPTY, ...backup.form }); setVersion(v => v + 1); setEditorKey(k => k + 1); setBackup(null); toast('Cópia local recuperada. Revise e salve.') }
  const discardBackup = () => { localStorage.removeItem(draftKey(idRef.current)); setBackup(null) }

  const onEditorInit = html => { if (loadedHtml.current && textLength(loadedHtml.current) > 0 && textLength(html) < textLength(loadedHtml.current) * 0.99) setLegacyWarning(true) }

  // ---------- renderização ----------
  if (load.status === 'loading') return <Loading />
  if (load.status === 'error') return <Failure error={load.error} onRetry={loadArticle} title="Não foi possível abrir o artigo" />
  if (!canWrite && !idRef.current) return <Failure error={{ message: 'Você não tem permissão para criar artigos.' }} />

  const indicator = {
    saving: { icon: <Loader2 size={14} className="spin" aria-hidden="true" />, text: 'Salvando…', tone: 'saving' },
    saved: { icon: null, text: save.message || 'Rascunho salvo.', tone: 'saved' },
    dirty: { icon: null, text: published ? 'Alterações não salvas.' : 'Alterações não salvas.', tone: 'dirty' },
    error: { icon: <AlertTriangle size={14} aria-hidden="true" />, text: `Falha ao salvar${save.message ? `: ${save.message}` : '.'}`, tone: 'error' },
  }[save.kind] || (dirty ? { icon: null, text: 'Alterações não salvas.', tone: 'dirty' } : null)

  const seo = effectiveSeo({ ...form, slug: form.slug.trim() || article?.slug || '' })

  return (
    <>
      <PageHeader
        title={idRef.current ? 'Editar artigo' : 'Novo artigo'}
        subtitle={article ? `Última alteração em ${fmtDateTime(article.updated_at)}` : 'Escolha o tema, escreva e salve como rascunho quando quiser.'}
        actions={<>
          {indicator && <span className={`adm-save adm-save-${indicator.tone}`} role="status" aria-live="polite">{indicator.icon}{indicator.text}</span>}
          {article && <Badge tone={statusTone(article.status)}>{STATUS_LABELS[article.status]}</Badge>}
          {article?.public_url && <a className="adm-btn adm-btn-ghost" href={article.public_url} target="_blank" rel="noopener noreferrer" title="Abre a versão pública atual, sem as alterações ainda não publicadas"><ExternalLink size={15} aria-hidden="true" /> Ver artigo publicado</a>}
        </>}
      />

      {backup && <Notice tone="info" actions={<div className="adm-notice-actions"><button className="adm-btn adm-btn-ghost" onClick={restoreBackup}>Recuperar</button><button className="adm-btn adm-btn-ghost" onClick={discardBackup}>Descartar</button></div>}>Há alterações não salvas deste artigo guardadas neste navegador ({fmtDateTime(backup.savedAt)}). Deseja recuperá-las?</Notice>}
      {conflict && <Notice tone="error" actions={<div className="adm-notice-actions"><button className="adm-btn adm-btn-ghost" onClick={reloadFromServer}>Carregar versão do servidor</button><button className="adm-btn adm-btn-danger-ghost" onClick={overwrite}>Manter as minhas alterações</button></div>}>{conflict.message}</Notice>}
      {legacyWarning && <Notice tone="info" actions={<button className="adm-btn adm-btn-ghost" onClick={() => setLegacyWarning(false)}>Entendi</button>}>Este artigo contém formatações antigas que o editor não reconhece. Parte delas pode mudar quando você salvar. Use “Versões anteriores” para restaurar o texto original, se necessário.</Notice>}
      {!canWrite && <Notice tone="info">Você pode visualizar este artigo, mas não tem permissão para alterá-lo.</Notice>}

      <div className="adm-editor-layout">
        <Card title="Identificação" className="adm-area-ident">
          <Field label="Tema" htmlFor="ed-theme" error={errors.theme}>
            <select id="ed-theme" value={form.theme} disabled={!canWrite} onChange={event => change('theme', event.target.value)}>
              <option value="">Selecione o tema…</option>
              {themes.map(item => <option key={item.id} value={item.id}>{item.category_name} › {item.name}</option>)}
            </select>
          </Field>
          <div className="adm-two">
            <Field label="Categoria (derivada do tema)" htmlFor="ed-cat"><input id="ed-cat" value={theme?.category_name || article?.theme_detail?.category.name || '—'} readOnly /></Field>
            <Field label="Artigo nº" htmlFor="ed-number" error={errors.article_number} hint={numberHint || 'Posição do artigo no tema.'}><input id="ed-number" type="number" min="1" value={form.article_number ?? ''} disabled={!canWrite} onChange={event => { numberTouched.current = true; change('article_number', event.target.value) }} /></Field>
          </div>
          <Field label="Endereço na URL" htmlFor="ed-slug" error={errors.slug} hint={published ? 'Atenção: alterar o endereço de um artigo publicado quebra os links existentes.' : 'Deixe em branco para gerar a partir do título.'}><input id="ed-slug" value={form.slug} disabled={!canWrite} onChange={event => change('slug', event.target.value)} maxLength={240} /></Field>
          <UrlPreview slug={form.slug} savedSlug={article?.slug || ''} published={published} />
        </Card>

        <Card className="adm-area-main">
          <Field label="Título" htmlFor="ed-title" error={errors.title}><input id="ed-title" className="adm-input-title" placeholder="Título do artigo" value={form.title} disabled={!canWrite} onChange={event => change('title', event.target.value)} maxLength={220} /></Field>
          <Field label="Subtítulo" htmlFor="ed-sub" error={errors.subtitle}><input id="ed-sub" className="adm-input-subtitle" placeholder="Subtítulo (opcional)" value={form.subtitle} disabled={!canWrite} onChange={event => change('subtitle', event.target.value)} maxLength={240} /></Field>
          <Field label="Resumo" htmlFor="ed-excerpt" error={errors.excerpt} hint={`${form.excerpt.length}/500 caracteres. Aparece nos cartões e nos buscadores.`}><textarea id="ed-excerpt" rows={3} value={form.excerpt} disabled={!canWrite} onChange={event => change('excerpt', event.target.value)} maxLength={500} /></Field>
          <div className="adm-label">Conteúdo</div>
          {errors.content && <p className="adm-form-error" role="alert">{errors.content}</p>}
          <Suspense fallback={<div className="adm-editor adm-editor-loading" />}>
            <RichEditor academic key={editorKey} value={form.content} onChange={onContent} disabled={!canWrite} onInit={onEditorInit} />
          </Suspense>
          <div className="adm-actionbar">
            <button className="adm-btn adm-btn-ghost" onClick={() => setDialog('preview')} disabled={!form.theme}><Eye size={16} aria-hidden="true" /> Pré-visualizar</button>
            <span className="adm-spacer" />
            {canWrite && <button className="adm-btn adm-btn-ghost" onClick={saveManual} disabled={save.kind === 'saving' || (!dirty && Boolean(idRef.current))}><Save size={16} aria-hidden="true" /> {published ? 'Salvar alterações' : 'Salvar rascunho'}</button>}
            {can('articles.publish_article') && !published && <button className="adm-btn adm-btn-primary" onClick={() => setDialog('publish')} disabled={!form.theme || !form.title.trim()}><Globe size={16} aria-hidden="true" /> Publicar artigo</button>}
            {can('articles.publish_article') && published && <button className="adm-btn adm-btn-danger-ghost" onClick={() => setDialog('unpublish')}><EyeOff size={16} aria-hidden="true" /> Despublicar</button>}
          </div>
        </Card>

        <Card title="Imagem de capa" className="adm-area-cover">
          <div className="adm-cover-row">
            {form.cover_asset && coverUrl ? <img src={coverUrl} alt="" /> : <span className="adm-cover-empty"><ImageIcon size={22} aria-hidden="true" />Sem capa</span>}
            <div>
              <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setDialog('cover')} disabled={!canWrite || !can('articles.view_mediaasset')}>{form.cover_asset ? 'Trocar imagem' : 'Escolher ou enviar'}</button>
              {form.cover_asset && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => { change('cover_asset', null); setCoverUrl('') }}>Remover</button>}
            </div>
          </div>
          <p className="adm-muted">Imagens são convertidas automaticamente para WebP otimizado.</p>
          {form.cover_asset && <><Field label="Texto alternativo" htmlFor="ed-calt"><input id="ed-calt" value={form.cover_alt} onChange={event => change('cover_alt', event.target.value)} maxLength={220} /></Field><Field label="Crédito" htmlFor="ed-ccred"><input id="ed-ccred" value={form.cover_credit} onChange={event => change('cover_credit', event.target.value)} maxLength={200} /></Field></>}
        </Card>

        <Card title="Bibliografia recomendada" className="adm-area-books">
          <ArticleBooks articleId={idRef.current} published={published} canWrite={canWrite} canCreateBooks={can('articles.add_book')} />
        </Card>

        <Card title="Autoria e publicação" className="adm-area-pub">
          <Field label="Autor" htmlFor="ed-author" error={errors.author}><input id="ed-author" value={form.author} disabled={!canWrite} onChange={event => change('author', event.target.value)} maxLength={120} /></Field>
          <Field label="Etiquetas" htmlFor="ed-tags" hint="Separadas por vírgula." error={errors.tags}><input id="ed-tags" value={form.tags} disabled={!canWrite} onChange={event => change('tags', event.target.value)} maxLength={300} /></Field>
          <label className="adm-check"><input type="checkbox" checked={form.featured} disabled={!canWrite} onChange={event => change('featured', event.target.checked)} /> Artigo em destaque</label>
          <label className="adm-check"><input type="checkbox" checked={form.allow_comments} disabled={!canWrite} onChange={event => change('allow_comments', event.target.checked)} /> Permitir comentários</label>
          <Field label="Fontes e referências (texto simples)" htmlFor="ed-refs" hint="Aparece ao final do artigo. Para referências formatadas, use o bloco “Referências” no editor."><textarea id="ed-refs" rows={3} value={form.references} disabled={!canWrite} onChange={event => change('references', event.target.value)} /></Field>
          {article && <dl className="adm-meta"><div><dt>Situação</dt><dd>{STATUS_LABELS[article.status]}</dd></div><div><dt>Publicado em</dt><dd>{article.published_at ? fmtDateTime(article.published_at) : '—'}</dd></div><div><dt>Visualizações</dt><dd>{article.views}</dd></div><div><dt>Comentários</dt><dd>{article.comments_count}</dd></div></dl>}
          {idRef.current && can('articles.view_article') && <button className="adm-btn adm-btn-ghost" onClick={() => setDialog('revisions')}><History size={15} aria-hidden="true" /> Versões anteriores</button>}
        </Card>

        <Card title="Buscadores (SEO)" className="adm-area-seo">
          <p className="adm-muted">Opcional. Em branco, o site usa automaticamente o título, o resumo e o endereço oficial do artigo.</p>
          <Field label="Título para buscadores" htmlFor="ed-seot" hint={`${form.seo_title.length}/${SEO_TITLE_MAX} · em branco: usa o título do artigo`} error={errors.seo_title}><input id="ed-seot" value={form.seo_title} placeholder={form.title} disabled={!canWrite} onChange={event => change('seo_title', event.target.value)} maxLength={SEO_TITLE_MAX} /></Field>
          <Field label="Descrição para buscadores" htmlFor="ed-seod" hint={`${form.seo_description.length}/${SEO_DESCRIPTION_MAX} · em branco: usa o resumo${seo.auto.descriptionFromContent ? ' (sem resumo, usa o início do texto)' : ''}`} error={errors.seo_description}><textarea id="ed-seod" rows={2} value={form.seo_description} placeholder={seo.auto.description ? seo.description : ''} disabled={!canWrite} onChange={event => change('seo_description', event.target.value)} maxLength={SEO_DESCRIPTION_MAX} /></Field>
          <Field label="URL canônica" htmlFor="ed-canon" hint="Em branco: usa o endereço público oficial do artigo." error={errors.canonical_url}><input id="ed-canon" type="url" value={form.canonical_url} placeholder={seo.auto.canonical ? seo.canonical : ''} disabled={!canWrite} onChange={event => change('canonical_url', event.target.value)} /></Field>
          <div className="adm-seoprev" data-testid="seo-preview">
            <small>Valores que serão usados</small>
            <dl>
              <div><dt>Título{seo.auto.title ? ' (automático)' : ''}</dt><dd>{seo.title || '—'}</dd></div>
              <div><dt>Descrição{seo.auto.description ? ' (automática)' : ''}</dt><dd>{seo.description || '—'}</dd></div>
              <div><dt>Canônica{seo.auto.canonical ? ' (automática)' : ''}</dt><dd>{seo.canonical || 'Definida quando o endereço do artigo for gerado.'}</dd></div>
            </dl>
          </div>
        </Card>

        <Card title="Integração com o YouTube" className="adm-area-yt">
          <Field label="URL do vídeo" htmlFor="ed-yt" error={errors.youtube_url}><input id="ed-yt" type="url" placeholder="https://www.youtube.com/watch?v=…" value={form.youtube_url} disabled={!canWrite} onChange={event => change('youtube_url', event.target.value)} /></Field>
          <div className="adm-three">
            <Field label="Duração" htmlFor="ed-dur" error={errors.video_duration}><input id="ed-dur" placeholder="18:42" value={form.video_duration} disabled={!canWrite} onChange={event => change('video_duration', event.target.value)} maxLength={20} /></Field>
            <Field label="Temporada" htmlFor="ed-season" error={errors.youtube_season}><input id="ed-season" type="number" min="1" value={form.youtube_season ?? ''} disabled={!canWrite} onChange={event => change('youtube_season', event.target.value)} /></Field>
            <Field label="Episódio" htmlFor="ed-ep" error={errors.youtube_episode}><input id="ed-ep" type="number" min="1" value={form.youtube_episode ?? ''} disabled={!canWrite} onChange={event => change('youtube_episode', event.target.value)} /></Field>
          </div>
          <p className="adm-muted">A numeração do artigo no site é independente da temporada e do episódio do YouTube.</p>
        </Card>
      </div>

      {dialog === 'cover' && <MediaPicker onClose={() => setDialog(null)} onSelect={asset => { setForm(current => ({ ...current, cover_asset: asset.id, cover_alt: current.cover_alt || asset.alt_text, cover_credit: current.cover_credit || asset.credit })); setCoverUrl(asset.url); setVersion(v => v + 1); setDialog(null) }} />}
      {dialog === 'save-published' && <ConfirmDialog title="Atualizar conteúdo público" confirmLabel="Atualizar artigo publicado" busy={busy} onConfirm={confirmSavePublished} onCancel={() => setDialog(null)}>Este artigo está <b>publicado</b>. Ao confirmar, as alterações ficarão visíveis imediatamente para todos os leitores.</ConfirmDialog>}
      {dialog === 'publish' && <ConfirmDialog title="Publicar artigo" confirmLabel="Publicar agora" busy={busy} onConfirm={doPublish} onCancel={() => setDialog(null)}>Publicar <b>{form.title || 'este artigo'}</b>? {dirty ? 'As alterações pendentes serão salvas antes. ' : ''}Ele ficará visível para todos os leitores.</ConfirmDialog>}
      {dialog === 'unpublish' && <ConfirmDialog title="Despublicar artigo" tone="danger" confirmLabel="Despublicar" busy={busy} onConfirm={doUnpublish} onCancel={() => setDialog(null)}>O artigo deixará de aparecer no site e voltará para rascunho. O endereço atual será preservado.</ConfirmDialog>}
      {dialog === 'preview' && <PreviewOverlay form={form} id={idRef.current} onClose={() => setDialog(null)} />}
      {dialog === 'revisions' && <RevisionsModal id={idRef.current} published={published} canRestore={can('articles.change_article')} onClose={() => setDialog(null)} onRestored={async () => { setDialog(null); await loadArticle(); toast('Versão restaurada.') }} />}
    </>
  )
}

function PreviewOverlay({ form, id, onClose }) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  useEffect(() => {
    api.post('/articles/preview/', { ...toPayload(form), id }).then(data => setState({ status: 'ready', data, error: null })).catch(error => setState({ status: 'error', data: null, error }))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const esc = event => { if (event.key === 'Escape') onClose() }; document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc) }, [onClose])
  return (
    <div className="adm-preview" role="dialog" aria-modal="true" aria-label="Pré-visualização do artigo">
      <div className="adm-preview-bar"><b>Pré-visualização</b><span>Como o artigo aparecerá no site. Nada foi publicado.</span><button className="adm-btn adm-btn-primary" onClick={onClose} autoFocus>Fechar</button></div>
      <div className="adm-preview-body">
        {state.status === 'loading' && <Loading />}
        {state.status === 'error' && <Failure error={state.error} />}
        {state.status === 'ready' && <ArticleContent article={state.data} />}
      </div>
    </div>
  )
}

function RevisionsModal({ id, published, canRestore, onClose, onRestored }) {
  const toast = useToast()
  const [state, setState] = useState({ status: 'loading', rows: [], error: null })
  const [target, setTarget] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.get(`/articles/${id}/revisions/`).then(rows => setState({ status: 'ready', rows, error: null })).catch(error => setState({ status: 'error', rows: [], error })) }, [id])
  const KIND = { manual: 'Salvamento manual', autosave: 'Salvamento automático', publish: 'Publicação', restore: 'Antes de restaurar' }
  const restore = async () => {
    setBusy(true)
    try { await api.post(`/articles/${id}/revisions/${target.id}/restore/`, {}, { confirmPublic: published }); onRestored() } catch (error) { toast(error.message, 'error'); setTarget(null) } finally { setBusy(false) }
  }
  return (
    <Modal title="Versões anteriores" onClose={onClose}>
      {state.status === 'loading' && <Loading />}
      {state.status === 'error' && <Failure error={state.error} />}
      {state.status === 'ready' && (state.rows.length === 0 ? <p className="adm-muted">Ainda não há versões anteriores. Elas são guardadas a cada alteração do título ou do conteúdo (as 30 mais recentes).</p> : (
        <ul className="adm-revisions">{state.rows.map(row => <li key={row.id}><div><b>{fmtDateTime(row.created_at)}</b><small>{KIND[row.kind]}{row.created_by_name ? ` · ${row.created_by_name}` : ''}</small><span>{row.title}</span></div>{canRestore && <button className="adm-btn adm-btn-ghost" onClick={() => setTarget(row)}>Restaurar</button>}</li>)}</ul>
      ))}
      {target && <ConfirmDialog title="Restaurar versão" confirmLabel="Restaurar" busy={busy} onConfirm={restore} onCancel={() => setTarget(null)}>Restaurar o título e o conteúdo de <b>{fmtDateTime(target.created_at)}</b>? O estado atual será guardado como uma nova versão.{published ? ' O artigo está publicado: a mudança fica visível imediatamente.' : ''}</ConfirmDialog>}
    </Modal>
  )
}
