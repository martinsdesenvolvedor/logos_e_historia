import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { AlertTriangle, Eye, EyeOff, ExternalLink, Globe, History, ImageIcon, Loader2, Save } from 'lucide-react'
import { api, AdminError } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { MediaPicker } from '../MediaPicker'
import { RelationsEditor } from '../RelationsEditor'
import { TermProfile } from '../../components/GlossaryProfile'
import { Badge, Card, ConfirmDialog, Failure, Field, Loading, Modal, Notice, PageHeader, STATUS_LABELS, fmtDateTime, statusTone, useToast, useUnsaved } from '../ui'

const RichEditor = lazy(() => import('../editor/RichEditor'))

const OPTIONAL = 'Opcional: preencha somente quando for pertinente. Seções vazias não aparecem no site.'
const TEXTS = [
  { key: 'explanation', label: 'Explicação completa', hint: 'Opcional: definições curtas não precisam de explicação longa. Seções vazias não aparecem no site.' },
  { key: 'etymology', label: 'Etimologia', hint: `${OPTIONAL} Não registre etimologias sem fonte.` },
  { key: 'context', label: 'Contexto histórico ou teológico', hint: OPTIONAL },
  { key: 'application', label: 'Aplicação', hint: OPTIONAL },
  { key: 'examples', label: 'Exemplos', hint: OPTIONAL },
]
const IMAGE_KINDS = [
  { value: 'conceptual', label: 'Ilustração conceitual' },
  { value: 'artistic', label: 'Representação artística' },
  { value: 'documented', label: 'Imagem histórica documentada' },
]
const ROLES = [{ value: 'cited', label: 'Obra citada ou consultada' }, { value: 'primary', label: 'Fonte primária ou documento' }, { value: 'further', label: 'Leitura complementar' }]
const EMPTY = {
  term: '', slug: '', alternative_names: '', synonyms: '', cover_asset: null, cover_alt: '', cover_credit: '', image_kind: 'conceptual', summary: '',
  explanation: '', etymology: '', context: '', application: '', examples: '', period: '', areas: [], featured: false, seo_title: '', seo_description: '',
}
const FIELDS = Object.keys(EMPTY)
const AUTOSAVE_MS = 5000
const toForm = data => Object.fromEntries(FIELDS.map(key => [key, data[key] === null || data[key] === undefined ? EMPTY[key] : data[key]]))
const toPayload = form => ({ ...form, period: form.period ? Number(form.period) : null, cover_asset: form.cover_asset ?? null })
const draftKey = id => `logos-admin-glossary:${id || 'new'}`
const fieldErrorsOf = error => (error instanceof AdminError ? Object.fromEntries(Object.entries(error.data || {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.join(' ')])) : {})

export default function GlossaryEditorPage() {
  const { id: routeId } = useParams()
  const toast = useToast()
  const { can, lock, unlockTick } = useAdmin()
  const { setUnsaved } = useUnsaved()

  const [load, setLoad] = useState({ status: routeId ? 'loading' : 'ready', error: null })
  const [periods, setPeriods] = useState([])
  const [areas, setAreas] = useState([])
  const [event, setEvent] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [version, setVersion] = useState(0)
  const [editorKey, setEditorKey] = useState(0)
  const [tab, setTab] = useState('explanation')
  const [save, setSave] = useState({ kind: 'idle', message: '' })
  const [errors, setErrors] = useState({})
  const [conflict, setConflict] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState(false)
  const [backup, setBackup] = useState(null)
  const [coverUrl, setCoverUrl] = useState('')

  const idRef = useRef(routeId ? Number(routeId) : null)
  const updatedAt = useRef(null)
  const snapshot = useRef(JSON.stringify(EMPTY))
  const saving = useRef(false)
  const relConfirmed = useRef(false)

  const published = event?.status === 'published'
  const canPublish = can('articles.publish_glossaryterm')
  // registro publicado: somente quem publica altera (regra também no servidor)
  const canWrite = idRef.current ? can('articles.change_glossaryterm') && (!published || canPublish) : can('articles.add_glossaryterm')
  const dirty = useMemo(() => JSON.stringify(form) !== snapshot.current, [form, version]) // eslint-disable-line react-hooks/exhaustive-deps

  const loadEvent = useCallback(async () => {
    if (!routeId) return
    setLoad({ status: 'loading', error: null })
    try {
      const data = await api.get(`/glossary/${routeId}/`)
      idRef.current = data.id
      updatedAt.current = data.updated_at
      const next = toForm(data)
      snapshot.current = JSON.stringify(next)
      setEvent(data); setForm(next); setCoverUrl(data.cover?.url || ''); setEditorKey(k => k + 1); setLoad({ status: 'ready', error: null })
      const raw = localStorage.getItem(draftKey(data.id))
      if (raw) {
        try { const saved = JSON.parse(raw); if (saved?.form && JSON.stringify(saved.form) !== snapshot.current && new Date(saved.savedAt) > new Date(data.updated_at)) setBackup(saved) } catch { localStorage.removeItem(draftKey(data.id)) }
      }
    } catch (error) { setLoad({ status: 'error', error }) }
  }, [routeId])

  useEffect(() => { loadEvent() }, [loadEvent])
  useEffect(() => {
    api.get('/periods/?page_size=200').then(data => setPeriods(data.results ?? data)).catch(() => {})
    api.get('/areas/?page_size=200').then(data => setAreas(data.results ?? data)).catch(() => {})
    if (!routeId) {
      const raw = localStorage.getItem(draftKey(null))
      if (raw) { try { const saved = JSON.parse(raw); if (saved?.form?.term) setBackup(saved) } catch { localStorage.removeItem(draftKey(null)) } }
    }
  }, [routeId])

  const change = useCallback((key, value) => { setForm(current => ({ ...current, [key]: value })); setVersion(v => v + 1); setErrors(current => ({ ...current, [key]: undefined })) }, [])

  useEffect(() => {
    if (!dirty) return undefined
    const timer = window.setTimeout(() => { try { localStorage.setItem(draftKey(idRef.current), JSON.stringify({ savedAt: new Date().toISOString(), form })) } catch { /* armazenamento cheio */ } }, 800)
    return () => window.clearTimeout(timer)
  }, [form, dirty])
  useEffect(() => { setUnsaved(dirty || save.kind === 'saving'); return () => setUnsaved(false) }, [dirty, save.kind, setUnsaved])

  const persist = useCallback(async ({ background = false, confirmPublic = false } = {}) => {
    if (saving.current || !canWrite) return null
    if (!form.term.trim()) { if (!background) { setErrors({ term: 'Informe o termo principal.' }); setSave({ kind: 'error', message: 'Informe o termo para salvar.' }) } return null }
    saving.current = true
    setSave({ kind: 'saving', message: '' })
    const sent = JSON.stringify(form)
    try {
      const data = idRef.current
        ? await api.patch(`/glossary/${idRef.current}/`, { ...toPayload(form), ...(updatedAt.current ? { expected_updated_at: updatedAt.current } : {}) }, { background, confirmPublic })
        : await api.post('/glossary/', toPayload(form), { background })
      const wasNew = !idRef.current
      idRef.current = data.id
      updatedAt.current = data.updated_at
      const saved = { ...toForm(data), ...Object.fromEntries(TEXTS.map(t => [t.key, JSON.parse(sent)[t.key]])) } // mantém o HTML do editor
      snapshot.current = JSON.stringify(saved)
      setEvent(data); setCoverUrl(data.cover?.url || '')
      setForm(current => (JSON.stringify(current) === sent ? saved : current))
      localStorage.removeItem(draftKey(wasNew ? null : data.id))
      if (wasNew) window.history.replaceState(window.history.state, '', `/painel-admin/glossario/${data.id}/editar`)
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

  // autosave somente de rascunhos (o servidor recusa salvamento automático de publicados)
  useEffect(() => {
    if (!dirty) return undefined
    setSave(current => (current.kind === 'saving' ? current : { kind: 'dirty', message: '' }))
    if (published || lock || !canWrite || conflict || dialog) return undefined
    const timer = window.setTimeout(() => { if (form.term.trim()) persist({ background: true }) }, AUTOSAVE_MS)
    return () => window.clearTimeout(timer)
  }, [version, dirty, published, lock, canWrite, conflict, dialog]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (unlockTick > 0 && dirty && !published) persist({ background: false }) }, [unlockTick]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveManual = () => { if (published) setDialog('save-published'); else persist().then(data => data && toast('Rascunho salvo.')) }
  const confirmSavePublished = async () => { setBusy(true); const data = await persist({ confirmPublic: true }); setBusy(false); if (data) { setDialog(null); toast('Conteúdo público atualizado.') } else setDialog(null) }
  const doPublish = async () => {
    setBusy(true)
    try {
      if (dirty || !idRef.current) { const data = await persist(); if (!data) { setDialog(null); return } }
      const data = await api.post(`/glossary/${idRef.current}/publish/`)
      updatedAt.current = data.updated_at; setEvent(data); toast('Termo publicado.'); setDialog(null)
    } catch (error) { toast(error.message, 'error'); setDialog(null) } finally { setBusy(false) }
  }
  const doUnpublish = async () => {
    setBusy(true)
    try { const data = await api.post(`/glossary/${idRef.current}/unpublish/`); updatedAt.current = data.updated_at; setEvent(data); toast('Termo despublicado. Voltou para rascunho.'); setDialog(null) } catch (error) { toast(error.message, 'error'); setDialog(null) } finally { setBusy(false) }
  }
  const reloadFromServer = async () => { setConflict(null); localStorage.removeItem(draftKey(idRef.current)); await loadEvent(); setSave({ kind: 'idle', message: '' }) }
  const overwrite = () => { updatedAt.current = conflict.data.current_updated_at; setConflict(null); persist({ confirmPublic: published }) }
  const restoreBackup = () => { setForm({ ...EMPTY, ...backup.form }); setVersion(v => v + 1); setEditorKey(k => k + 1); setBackup(null); toast('Cópia local recuperada. Revise e salve.') }
  const discardBackup = () => { localStorage.removeItem(draftKey(idRef.current)); setBackup(null) }

  if (load.status === 'loading') return <Loading />
  if (load.status === 'error') return <Failure error={load.error} onRetry={loadEvent} title="Não foi possível abrir o termo" />
  if (!idRef.current && !can('articles.add_glossaryterm')) return <Failure error={{ message: 'Você não tem permissão para cadastrar termos do glossário.' }} />

  const indicator = {
    saving: { icon: <Loader2 size={14} className="spin" aria-hidden="true" />, text: 'Salvando…', tone: 'saving' },
    saved: { icon: null, text: save.message || 'Rascunho salvo.', tone: 'saved' },
    dirty: { icon: null, text: 'Alterações não salvas.', tone: 'dirty' },
    error: { icon: <AlertTriangle size={14} aria-hidden="true" />, text: `Falha ao salvar${save.message ? `: ${save.message}` : '.'}`, tone: 'error' },
  }[save.kind] || (dirty ? { icon: null, text: 'Alterações não salvas.', tone: 'dirty' } : null)
  const relPath = kind => (idRef.current ? `/glossary/${idRef.current}/relations/${kind}/` : null)
  const relProps = { published, canWrite, confirmedRef: relConfirmed }
  const textTab = TEXTS.find(t => t.key === tab)
  const filled = key => (form[key] || '').replace(/<[^>]+>/g, '').trim().length > 0

  return (
    <>
      <PageHeader
        title={idRef.current ? 'Editar termo do glossário' : 'Novo termo do glossário'}
        subtitle={event ? `Última alteração em ${fmtDateTime(event.updated_at)}` : 'Preencha o termo e salve como rascunho quando quiser.'}
        actions={<>
          {indicator && <span className={`adm-save adm-save-${indicator.tone}`} role="status" aria-live="polite">{indicator.icon}{indicator.text}</span>}
          {event && <Badge tone={statusTone(event.status)}>{STATUS_LABELS[event.status]}</Badge>}
          {event?.public_url && <a className="adm-btn adm-btn-ghost" href={event.public_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" /> Ver no site</a>}
        </>}
      />
      {backup && <Notice tone="info" actions={<div className="adm-notice-actions"><button className="adm-btn adm-btn-ghost" onClick={restoreBackup}>Recuperar</button><button className="adm-btn adm-btn-ghost" onClick={discardBackup}>Descartar</button></div>}>Há alterações não salvas deste termo guardadas neste navegador ({fmtDateTime(backup.savedAt)}). Deseja recuperá-las?</Notice>}
      {conflict && <Notice tone="error" actions={<div className="adm-notice-actions"><button className="adm-btn adm-btn-ghost" onClick={reloadFromServer}>Carregar versão do servidor</button><button className="adm-btn adm-btn-danger-ghost" onClick={overwrite}>Manter as minhas alterações</button></div>}>{conflict.message}</Notice>}
      {published && !canPublish && <Notice tone="info">Este termo está publicado. Somente quem tem permissão de publicação pode alterá-lo.</Notice>}
      {!published && !canWrite && idRef.current && <Notice tone="info">Você pode visualizar este termo, mas não tem permissão para alterá-lo.</Notice>}

      <div className="adm-editor-layout adm-person-layout">
        <Card title="Identificação" className="adm-area-ident">
          <Field label="Termo principal" htmlFor="gl-term" error={errors.term}><input id="gl-term" className="adm-input-title" value={form.term} disabled={!canWrite} onChange={e => change('term', e.target.value)} maxLength={160} /></Field>
          <Field label="Endereço na URL" htmlFor="gl-slug" error={errors.slug} hint={published ? 'Atenção: alterar o endereço de um termo publicado quebra os links existentes.' : 'Deixe em branco para gerar a partir do termo.'}><input id="gl-slug" value={form.slug} disabled={!canWrite} onChange={e => change('slug', e.target.value)} maxLength={180} /></Field>
          <Field label="Nomes alternativos" htmlFor="gl-alt" hint="Um por linha. Entram na pesquisa do glossário."><textarea id="gl-alt" rows={2} value={form.alternative_names} disabled={!canWrite} onChange={e => change('alternative_names', e.target.value)} /></Field>
          <Field label="Variantes e sinônimos" htmlFor="gl-syn" hint="Um por linha (grafias, formas em outras línguas, sinônimos)."><textarea id="gl-syn" rows={2} value={form.synonyms} disabled={!canWrite} onChange={e => change('synonyms', e.target.value)} /></Field>
          <Field label="Período histórico" htmlFor="gl-period" hint="Somente quando pertinente." error={errors.period}>
            <select id="gl-period" value={form.period || ''} disabled={!canWrite} onChange={e => change('period', e.target.value)}><option value="">Sem período</option>{periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </Field>
          <div className="adm-label">Áreas de conhecimento</div>
          {areas.length === 0 ? <p className="adm-muted">Nenhuma área cadastrada.</p> : <div className="adm-chips-check">{areas.map(a => (
            <label key={a.id} className="adm-check"><input type="checkbox" checked={form.areas.includes(a.id)} disabled={!canWrite} onChange={e => change('areas', e.target.checked ? [...form.areas, a.id] : form.areas.filter(x => x !== a.id))} /> {a.name}</label>
          ))}</div>}
        </Card>

        <Card className="adm-area-main">
          <Field label="Definição breve" htmlFor="gl-summary" error={errors.summary} hint={`${form.summary.length}/500 caracteres. Obrigatória para publicar; aparece em destaque, nos cartões e na pesquisa.`}><textarea id="gl-summary" rows={3} value={form.summary} disabled={!canWrite} onChange={e => change('summary', e.target.value)} maxLength={500} /></Field>
          <div className="adm-tabs" role="tablist" aria-label="Seções do conceito">
            {TEXTS.map(t => <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'is-active' : ''} onClick={() => setTab(t.key)}>{t.label}{filled(t.key) && <i aria-label=" (preenchida)" />}</button>)}
          </div>
          {textTab.hint && <p className="adm-muted">{textTab.hint}</p>}
          {errors[tab] && <p className="adm-form-error" role="alert">{errors[tab]}</p>}
          <Suspense fallback={<div className="adm-editor adm-editor-loading" />}>
            <RichEditor key={`${tab}-${editorKey}`} value={form[tab]} onChange={html => change(tab, html)} disabled={!canWrite} />
          </Suspense>
          <div className="adm-actionbar">
            <button className="adm-btn adm-btn-ghost" onClick={() => setDialog('preview')} disabled={!form.term.trim()}><Eye size={16} aria-hidden="true" /> Pré-visualizar</button>
            <span className="adm-spacer" />
            {canWrite && <button className="adm-btn adm-btn-ghost" onClick={saveManual} disabled={save.kind === 'saving' || (!dirty && Boolean(idRef.current))}><Save size={16} aria-hidden="true" /> {published ? 'Salvar alterações' : 'Salvar rascunho'}</button>}
            {canPublish && !published && <button className="adm-btn adm-btn-primary" onClick={() => setDialog('publish')} disabled={!form.term.trim()}><Globe size={16} aria-hidden="true" /> Publicar</button>}
            {canPublish && published && <button className="adm-btn adm-btn-danger-ghost" onClick={() => setDialog('unpublish')}><EyeOff size={16} aria-hidden="true" /> Despublicar</button>}
          </div>
        </Card>

        <Card title="Imagem" className="adm-area-cover">
          <div className="adm-cover-row">
            {form.cover_asset && coverUrl ? <img src={coverUrl} alt="" className="adm-event-cover" /> : <span className="adm-cover-empty"><ImageIcon size={22} aria-hidden="true" />Sem imagem</span>}
            <div>
              <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setDialog('cover')} disabled={!canWrite || !can('articles.view_mediaasset')}>{form.cover_asset ? 'Trocar imagem' : 'Escolher ou enviar'}</button>
              {form.cover_asset && canWrite && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => { change('cover_asset', null); setCoverUrl('') }}>Remover</button>}
            </div>
          </div>
          <Field label="Natureza da imagem" htmlFor="gl-ikind" hint="Distingue imagens documentadas de representações artísticas e conceituais. Aparece na legenda."><select id="gl-ikind" value={form.image_kind} disabled={!canWrite} onChange={e => change('image_kind', e.target.value)}>{IMAGE_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select></Field>
          <Field label="Texto alternativo" htmlFor="gl-calt"><input id="gl-calt" value={form.cover_alt} disabled={!canWrite} onChange={e => change('cover_alt', e.target.value)} maxLength={220} /></Field>
          <Field label="Crédito e procedência" htmlFor="gl-ccred" hint="Autor da obra, acervo e licença, quando conhecidos."><input id="gl-ccred" value={form.cover_credit} disabled={!canWrite} onChange={e => change('cover_credit', e.target.value)} maxLength={240} /></Field>
        </Card>

        <Card title="Destaque e versões" className="adm-area-pub">
          <label className="adm-check"><input type="checkbox" checked={form.featured} disabled={!canWrite} onChange={e => change('featured', e.target.checked)} /> Conceito em destaque no glossário</label>
          <p className="adm-muted">O conceito em destaque mais recente aparece no topo do glossário e na Home.</p>
          {idRef.current && <button className="adm-btn adm-btn-ghost" onClick={() => setDialog('revisions')}><History size={15} aria-hidden="true" /> Versões anteriores</button>}
        </Card>

        <Card title="Fontes acadêmicas" className="adm-area-src">
          <p className="adm-muted">Obras efetivamente consultadas, fontes primárias e leituras complementares (seção “Referências bibliográficas e fontes”). Cada fonte é cadastrada uma única vez e reutilizada; a página e a nota valem só para este termo.</p>
          <RelationsEditor {...relProps} path={relPath('references')} lookup="references" addLabel="Adicionar fonte" emptyText="Nenhuma fonte associada." createHref={can('articles.add_academicreference') ? '/painel-admin/referencias?novo=1' : undefined} extras={[{ key: 'role', label: 'Tipo de uso', type: 'select', options: ROLES }, { key: 'locator', label: 'Página ou localização', type: 'text', maxLength: 120 }]} />
        </Card>

        <Card title="Livros recomendados (links de afiliado)" className="adm-area-books">
          <p className="adm-muted">Somente livros já cadastrados pelo administrador. Aparecem em “Leituras complementares”, separados das fontes.</p>
          <RelationsEditor {...relProps} path={relPath('books')} lookup="books" addLabel="Adicionar livro" emptyText="Nenhum livro associado." />
        </Card>

        <Card title="Relações" className="adm-area-rel">
          <div className="adm-label">Termos relacionados</div>
          <RelationsEditor {...relProps} path={relPath('terms')} lookup="glossary" excludeId={idRef.current} unique addLabel="Adicionar termo" emptyText="Nenhum termo relacionado." />
          <div className="adm-label">Personagens relacionados</div>
          <RelationsEditor {...relProps} path={relPath('people')} lookup="people" addLabel="Adicionar personagem" emptyText="Nenhum personagem relacionado." />
          <div className="adm-label">Eventos relacionados</div>
          <RelationsEditor {...relProps} path={relPath('events')} lookup="events" addLabel="Adicionar evento" emptyText="Nenhum evento relacionado." />
          <div className="adm-label">Artigos relacionados</div>
          <RelationsEditor {...relProps} path={relPath('articles')} lookup="articles" addLabel="Adicionar artigo" emptyText="Nenhum artigo relacionado." />
          <div className="adm-label">Temas relacionados</div>
          <RelationsEditor {...relProps} path={relPath('themes')} lookup="themes" addLabel="Adicionar tema" emptyText="Nenhum tema relacionado." />
          <p className="adm-muted">Documentos históricos: a associação é feita na ficha do próprio documento (Painel › Documentos históricos) e aparece aqui no site automaticamente.</p>
        </Card>

        <Card title="Buscadores (SEO)" className="adm-area-seo">
          <Field label="Título para buscadores" htmlFor="gl-seot" hint={`${form.seo_title.length}/60`} error={errors.seo_title}><input id="gl-seot" value={form.seo_title} disabled={!canWrite} onChange={e => change('seo_title', e.target.value)} maxLength={60} /></Field>
          <Field label="Descrição para buscadores" htmlFor="gl-seod" hint={`${form.seo_description.length}/160`} error={errors.seo_description}><textarea id="gl-seod" rows={2} value={form.seo_description} disabled={!canWrite} onChange={e => change('seo_description', e.target.value)} maxLength={160} /></Field>
        </Card>
      </div>

      {dialog === 'cover' && <MediaPicker onClose={() => setDialog(null)} onSelect={asset => { setForm(current => ({ ...current, cover_asset: asset.id, cover_alt: current.cover_alt || asset.alt_text, cover_credit: current.cover_credit || asset.credit })); setCoverUrl(asset.url); setVersion(v => v + 1); setDialog(null) }} />}
      {dialog === 'save-published' && <ConfirmDialog title="Atualizar conteúdo público" confirmLabel="Atualizar termo publicado" busy={busy} onConfirm={confirmSavePublished} onCancel={() => setDialog(null)}>Este termo está <b>publicado</b>. Ao confirmar, as alterações ficarão visíveis imediatamente para todos os leitores.</ConfirmDialog>}
      {dialog === 'publish' && <ConfirmDialog title="Publicar termo" confirmLabel="Publicar agora" busy={busy} onConfirm={doPublish} onCancel={() => setDialog(null)}>Publicar <b>{form.term}</b>? {dirty ? 'As alterações pendentes serão salvas antes. ' : ''}Para publicar são exigidos o termo e a definição breve; as demais seções são opcionais.</ConfirmDialog>}
      {dialog === 'unpublish' && <ConfirmDialog title="Despublicar termo" tone="danger" confirmLabel="Despublicar" busy={busy} onConfirm={doUnpublish} onCancel={() => setDialog(null)}>O termo deixará de aparecer no site e voltará para rascunho. O endereço atual será preservado.</ConfirmDialog>}
      {dialog === 'preview' && <PreviewOverlay form={form} id={idRef.current} onClose={() => setDialog(null)} />}
      {dialog === 'revisions' && <RevisionsModal id={idRef.current} published={published} canRestore={canWrite} onClose={() => setDialog(null)} onRestored={async () => { setDialog(null); await loadEvent(); toast('Versão restaurada.') }} />}
    </>
  )
}

function PreviewOverlay({ form, id, onClose }) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  useEffect(() => {
    api.post('/glossary/preview/', { ...toPayload(form), id }).then(data => setState({ status: 'ready', data, error: null })).catch(error => setState({ status: 'error', data: null, error }))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const esc = event => { if (event.key === 'Escape') onClose() }; document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc) }, [onClose])
  return (
    <div className="adm-preview" role="dialog" aria-modal="true" aria-label="Pré-visualização do termo">
      <div className="adm-preview-bar"><b>Pré-visualização</b><span>Como o conceito aparecerá no site. Nada foi publicado.</span><button className="adm-btn adm-btn-primary" onClick={onClose} autoFocus>Fechar</button></div>
      <div className="adm-preview-body">
        {state.status === 'loading' && <Loading />}
        {state.status === 'error' && <Failure error={state.error} />}
        {state.status === 'ready' && <TermProfile term={state.data} preview />}
      </div>
    </div>
  )
}

function RevisionsModal({ id, published, canRestore, onClose, onRestored }) {
  const toast = useToast()
  const [state, setState] = useState({ status: 'loading', rows: [], error: null })
  const [target, setTarget] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.get(`/glossary/${id}/revisions/`).then(rows => setState({ status: 'ready', rows, error: null })).catch(error => setState({ status: 'error', rows: [], error })) }, [id])
  const KIND = { manual: 'Salvamento manual', autosave: 'Salvamento automático', publish: 'Publicação', restore: 'Antes de restaurar' }
  const restore = async () => {
    setBusy(true)
    try { await api.post(`/glossary/${id}/revisions/${target.id}/restore/`, {}, { confirmPublic: published }); onRestored() } catch (error) { toast(error.message, 'error'); setTarget(null) } finally { setBusy(false) }
  }
  return (
    <Modal title="Versões anteriores" onClose={onClose}>
      {state.status === 'loading' && <Loading />}
      {state.status === 'error' && <Failure error={state.error} />}
      {state.status === 'ready' && (state.rows.length === 0 ? <p className="adm-muted">Ainda não há versões anteriores. Elas são guardadas a cada alteração dos textos (as 30 mais recentes).</p> : (
        <ul className="adm-revisions">{state.rows.map(row => <li key={row.id}><div><b>{fmtDateTime(row.created_at)}</b><small>{KIND[row.kind]}{row.created_by_name ? ` · ${row.created_by_name}` : ''}</small><span>{row.title}</span></div>{canRestore && <button className="adm-btn adm-btn-ghost" onClick={() => setTarget(row)}>Restaurar</button>}</li>)}</ul>
      ))}
      {target && <ConfirmDialog title="Restaurar versão" confirmLabel="Restaurar" busy={busy} onConfirm={restore} onCancel={() => setTarget(null)}>Restaurar os textos de <b>{fmtDateTime(target.created_at)}</b>? A versão atual será guardada antes{published ? ' e o conteúdo público será atualizado' : ''}.</ConfirmDialog>}
    </Modal>
  )
}
