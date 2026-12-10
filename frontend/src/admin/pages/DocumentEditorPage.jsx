import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Eye, EyeOff, ExternalLink, FileText, Globe, History, ImageIcon, Loader2, Save, Upload, X } from 'lucide-react'
import { api, AdminError } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { MediaPicker } from '../MediaPicker'
import { LookupSearch, RelationsEditor } from '../RelationsEditor'
import { HistoricalDateInput, emptyDate } from '../HistoricalDateInput'
import { DocumentProfile } from '../../components/DocumentProfile'
import { formatBytes } from '../../lib/documents'
import { Badge, Card, ConfirmDialog, Failure, Field, Loading, Modal, Notice, PageHeader, STATUS_LABELS, fmtDateTime, statusTone, useToast, useUnsaved } from '../ui'

const RichEditor = lazy(() => import('../editor/RichEditor'))

/** Documentos históricos (Etapa E): ficha acadêmica em 10 seções. O servidor aplica as regras de direitos e de publicação. */
const SECTIONS = [
  ['ident', 'Identificação'], ['class', 'Classificação histórica'], ['editorial', 'Conteúdo editorial'], ['prov', 'Procedência e acervo'],
  ['rights', 'Direitos e licenças'], ['texts', 'Transcrição e tradução'], ['files', 'Arquivos e imagens'], ['refs', 'Referências acadêmicas'],
  ['books', 'Leituras complementares'], ['rel', 'Conteúdos relacionados'],
]
const opts = pairs => pairs.map(([value, label]) => ({ value, label }))
const AUTHORSHIP = opts([['', 'Não informada'], ['known', 'Conhecida'], ['attributed', 'Atribuída'], ['collective', 'Coletiva ou institucional'], ['unknown', 'Desconhecida']])
const IMAGE_KINDS = opts([['contextual', 'Ilustração contextual'], ['artistic', 'Representação artística'], ['original', 'Documento original'], ['reproduction', 'Reprodução digital'], ['facsimile', 'Fac-símile']])
const REPOSITORY_KINDS = opts([['', 'Não informado'], ['library', 'Biblioteca'], ['archive', 'Arquivo'], ['museum', 'Museu'], ['university', 'Universidade'], ['other', 'Outra instituição']])
const TRANSLATION_KINDS = opts([['', 'Não informada'], ['historical', 'Tradução histórica'], ['modern', 'Tradução moderna'], ['own', 'Tradução própria do portal']])
const NUMBERING = opts([['', 'Não informada'], ['original', 'Numeração original preservada'], ['editorial', 'Numeração editorial acrescentada'], ['mixed', 'Original, com acréscimos editoriais identificados']])
const LOCATORS = [['page', 'Página'], ['folio', 'Fólio'], ['chapter', 'Capítulo'], ['section', 'Seção'], ['paragraph', 'Parágrafo'], ['article', 'Artigo'], ['canon', 'Cânon']]
const RIGHTS = opts([
  ['unverified', 'Direitos ainda não verificados'], ['public_domain', 'Domínio público verificado'], ['cc0', 'CC0'], ['cc_by', 'Creative Commons BY'],
  ['cc_by_sa', 'Creative Commons BY-SA'], ['non_commercial', 'Licença não comercial (incompatível: o portal tem publicidade)'], ['permission', 'Autorização expressa'],
  ['own', 'Produção própria do portal'], ['restricted', 'Reprodução restrita'], ['external_only', 'Somente consulta externa'],
])
const ASPECTS = [['original', 'Documento original'], ['image', 'Imagem ou fac-símile'], ['transcription', 'Transcrição'], ['translation', 'Tradução'], ['file', 'Arquivo para download']]
const REF_ROLES = opts([['cited', 'Obra citada ou consultada'], ['studied', 'Documento histórico estudado'], ['primary', 'Fonte primária'], ['edition', 'Edição ou tradução utilizada'], ['further', 'Leitura complementar acadêmica']])
const LOCATOR_OPTIONS = [{ value: '', label: 'Localizador…' }, ...opts(LOCATORS)]
const EDITORIAL = [['introduction', 'Introdução'], ['historical_context', 'Contexto histórico'], ['structure', 'Conteúdo e estrutura'], ['significance', 'Importância histórica'], ['reception', 'Recepção'], ['commentary', 'Comentários editoriais'], ['notes', 'Notas explicativas']]
const TEXTS = [['original_text', 'Texto original'], ['transcription', 'Transcrição'], ['translation', 'Tradução'], ['translation_notes', 'Notas de tradução']]
const HTML_KEYS = [...EDITORIAL, ...TEXTS].map(([key]) => key)
const LINKS = { author_person: 'author_detail', origin_event: 'event_detail', transcription_reference: 'transcription_reference_detail', translation_reference: 'translation_reference_detail' }
const NULLABLE = ['doc_type', 'period', 'accessed_on', ...Object.keys(LINKS), ...ASPECTS.map(([p]) => `${p}_verified_on`)]

const rightsEmpty = Object.fromEntries(ASPECTS.flatMap(([p]) => [[`${p}_rights`, 'unverified'], [`${p}_license`, ''], [`${p}_license_url`, ''], [`${p}_credit`, ''], [`${p}_evidence`, ''], [`${p}_verified_on`, '']]))
const EMPTY = {
  title: '', original_title: '', alternative_titles: '', slug: '', doc_type: '', original_language: '', authorship: '', author_name: '', author_person: null,
  period: '', areas: [], place_of_origin: '', origin_event: null, citation_unit: '', numbering: '', summary: '',
  ...Object.fromEntries(HTML_KEYS.map(key => [key, ''])),
  repository: '', repository_kind: '', collection: '', shelfmark: '', source_url: '', rights_page_url: '', accessed_on: '', consulted_edition: '', required_credit: '', provenance_notes: '',
  transcription_author: '', transcription_edition: '', transcription_institution: '', transcription_reference: null, transcription_version: '',
  translation_kind: '', translation_author: '', translation_edition: '', translation_institution: '', translation_reference: null, translation_version: '',
  file_enabled: false, cover_asset: null, cover_alt: '', cover_credit: '', cover_source: '', image_kind: 'contextual', featured: false, seo_title: '', seo_description: '',
  ...emptyDate('start'), ...emptyDate('end'), ...rightsEmpty,
}
const FIELDS = Object.keys(EMPTY)
const AUTOSAVE_MS = 5000
const toForm = data => Object.fromEntries(FIELDS.map(key => [key, data[key] === null || data[key] === undefined ? EMPTY[key] : data[key]]))
const toPayload = form => {
  const out = { ...form, cover_asset: form.cover_asset ?? null }
  for (const key of NULLABLE) out[key] = form[key] === '' || form[key] === undefined ? null : form[key]
  for (const key of ['doc_type', 'period']) out[key] = out[key] === null ? null : Number(out[key])
  return out
}
const draftKey = id => `logos-admin-document:${id || 'new'}`
const fieldErrorsOf = error => (error instanceof AdminError ? Object.fromEntries(Object.entries(error.data || {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.join(' ')])) : {})
const linksOf = data => Object.fromEntries(Object.entries(LINKS).map(([key, detail]) => [key, data?.[detail] || null]))
const SECTION_OF = {
  title: 'ident', slug: 'ident', summary: 'ident', doc_type: 'ident', period: 'class', end_year: 'class', start_year: 'class',
  accessed_on: 'prov', source_url: 'prov', rights_page_url: 'prov', cover_asset: 'files', file: 'files',
}

export default function DocumentEditorPage() {
  const { id: routeId } = useParams()
  const toast = useToast()
  const { can, lock, unlockTick } = useAdmin()
  const { setUnsaved } = useUnsaved()

  const [load, setLoad] = useState({ status: routeId ? 'loading' : 'ready', error: null })
  const [periods, setPeriods] = useState([])
  const [areas, setAreas] = useState([])
  const [types, setTypes] = useState([])
  const [doc, setDoc] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [links, setLinks] = useState(linksOf(null))
  const [version, setVersion] = useState(0)
  const [editorKey, setEditorKey] = useState(0)
  const [section, setSection] = useState('ident')
  const [edTab, setEdTab] = useState('introduction')
  const [txTab, setTxTab] = useState('transcription')
  const [save, setSave] = useState({ kind: 'idle', message: '' })
  const [errors, setErrors] = useState({})
  const [conflict, setConflict] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState(false)
  const [backup, setBackup] = useState(null)
  const [coverUrl, setCoverUrl] = useState('')
  const [pending, setPending] = useState(null) // PDF escolhido aguardando confirmação (documento publicado)

  const idRef = useRef(routeId ? Number(routeId) : null)
  const updatedAt = useRef(null)
  const snapshot = useRef(JSON.stringify(EMPTY))
  const saving = useRef(false)
  const relConfirmed = useRef(false)
  const fileInput = useRef(null)

  const published = doc?.status === 'published'
  const canPublish = can('articles.publish_historicaldocument')
  const canWrite = idRef.current ? can('articles.change_historicaldocument') && (!published || canPublish) : can('articles.add_historicaldocument')
  const dirty = useMemo(() => JSON.stringify(form) !== snapshot.current, [form, version]) // eslint-disable-line react-hooks/exhaustive-deps

  const apply = useCallback((data, { keepHtml = null } = {}) => {
    idRef.current = data.id
    updatedAt.current = data.updated_at
    const next = { ...toForm(data), ...(keepHtml ? Object.fromEntries(HTML_KEYS.map(k => [k, keepHtml[k]])) : {}) }
    snapshot.current = JSON.stringify(next)
    setDoc(data); setLinks(linksOf(data)); setCoverUrl(data.cover?.url || '')
    return next
  }, [])

  const loadDoc = useCallback(async () => {
    if (!routeId) return
    setLoad({ status: 'loading', error: null })
    try {
      const data = await api.get(`/documents/${routeId}/`)
      setForm(apply(data)); setEditorKey(k => k + 1); setLoad({ status: 'ready', error: null })
      const raw = localStorage.getItem(draftKey(data.id))
      if (raw) {
        try { const saved = JSON.parse(raw); if (saved?.form && JSON.stringify(saved.form) !== snapshot.current && new Date(saved.savedAt) > new Date(data.updated_at)) setBackup(saved) } catch { localStorage.removeItem(draftKey(data.id)) }
      }
    } catch (error) { setLoad({ status: 'error', error }) }
  }, [routeId, apply])

  useEffect(() => { loadDoc() }, [loadDoc])
  useEffect(() => {
    api.get('/periods/?page_size=200').then(data => setPeriods(data.results ?? data)).catch(() => {})
    api.get('/areas/?page_size=200').then(data => setAreas(data.results ?? data)).catch(() => {})
    api.get('/document-types/?page_size=200').then(data => setTypes(data.results ?? data)).catch(() => {})
    if (!routeId) {
      const raw = localStorage.getItem(draftKey(null))
      if (raw) { try { const saved = JSON.parse(raw); if (saved?.form?.title) setBackup(saved) } catch { localStorage.removeItem(draftKey(null)) } }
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
    if (!form.title.trim()) { if (!background) { setErrors({ title: 'Informe o título.' }); setSection('ident'); setSave({ kind: 'error', message: 'Informe o título para salvar.' }) } return null }
    saving.current = true
    setSave({ kind: 'saving', message: '' })
    const sent = JSON.stringify(form)
    try {
      const data = idRef.current
        ? await api.patch(`/documents/${idRef.current}/`, { ...toPayload(form), ...(updatedAt.current ? { expected_updated_at: updatedAt.current } : {}) }, { background, confirmPublic })
        : await api.post('/documents/', toPayload(form), { background })
      const wasNew = !idRef.current
      const saved = apply(data, { keepHtml: JSON.parse(sent) }) // mantém o HTML do editor
      setForm(current => (JSON.stringify(current) === sent ? saved : current))
      localStorage.removeItem(draftKey(wasNew ? null : data.id))
      if (wasNew) window.history.replaceState(window.history.state, '', `/painel-admin/documentos/${data.id}/editar`)
      setErrors({}); setConflict(null)
      setSave({ kind: 'saved', message: data.status === 'published' ? 'Alterações salvas.' : 'Rascunho salvo.' })
      return data
    } catch (error) {
      if (error.code === 'edit_conflict') { setConflict(error); setSave({ kind: 'error', message: 'Conflito de edição.' }) }
      else if (error.code === 'confirmation_required') { setDialog('save-published'); setSave({ kind: 'dirty', message: '' }) }
      else {
        const found = fieldErrorsOf(error)
        setErrors(found); setSave({ kind: 'error', message: error.message })
        const first = Object.keys(found).map(k => SECTION_OF[k] || (k.match(/^(original|image|transcription|translation|file)_(rights|license|license_url|credit|evidence|verified_on)$/) ? 'rights' : null)).find(Boolean)
        if (first && !background) setSection(first)
      }
      return null
    } finally { saving.current = false; setVersion(v => v + 1) }
  }, [form, canWrite, apply])

  // autosave somente de rascunhos (o servidor recusa salvamento automático de publicados)
  useEffect(() => {
    if (!dirty) return undefined
    setSave(current => (current.kind === 'saving' ? current : { kind: 'dirty', message: '' }))
    if (published || lock || !canWrite || conflict || dialog) return undefined
    const timer = window.setTimeout(() => { if (form.title.trim()) persist({ background: true }) }, AUTOSAVE_MS)
    return () => window.clearTimeout(timer)
  }, [version, dirty, published, lock, canWrite, conflict, dialog]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (unlockTick > 0 && dirty && !published) persist({ background: false }) }, [unlockTick]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveManual = () => { if (published) setDialog('save-published'); else persist().then(data => data && toast('Rascunho salvo.')) }
  const confirmSavePublished = async () => { setBusy(true); const data = await persist({ confirmPublic: true }); setBusy(false); setDialog(null); if (data) toast('Conteúdo público atualizado.') }
  const doPublish = async () => {
    setBusy(true)
    try {
      if (dirty || !idRef.current) { const data = await persist(); if (!data) { setDialog(null); return } }
      const data = await api.post(`/documents/${idRef.current}/publish/`)
      updatedAt.current = data.updated_at; setDoc(data); toast('Documento publicado.'); setDialog(null)
    } catch (error) { toast(error.message, 'error'); setDialog(null) } finally { setBusy(false) }
  }
  const doUnpublish = async () => {
    setBusy(true)
    try { const data = await api.post(`/documents/${idRef.current}/unpublish/`); updatedAt.current = data.updated_at; setDoc(data); toast('Documento despublicado. Voltou para rascunho.'); setDialog(null) } catch (error) { toast(error.message, 'error'); setDialog(null) } finally { setBusy(false) }
  }
  const reloadFromServer = async () => { setConflict(null); localStorage.removeItem(draftKey(idRef.current)); await loadDoc(); setSave({ kind: 'idle', message: '' }) }
  const overwrite = () => { updatedAt.current = conflict.data.current_updated_at; setConflict(null); persist({ confirmPublic: published }) }
  const restoreBackup = () => { setForm({ ...EMPTY, ...backup.form }); setVersion(v => v + 1); setEditorKey(k => k + 1); setBackup(null); toast('Cópia local recuperada. Revise e salve.') }
  const discardBackup = () => { localStorage.removeItem(draftKey(idRef.current)); setBackup(null) }

  // arquivo PDF: privado; envio e remoção só com o documento salvo (publicado exige confirmação)
  const afterFile = data => {
    updatedAt.current = data.updated_at
    setDoc(data)
    setForm(current => ({ ...current, file_enabled: data.file_enabled }))
    snapshot.current = JSON.stringify({ ...JSON.parse(snapshot.current), file_enabled: data.file_enabled })
    setVersion(v => v + 1)
  }
  const sendFile = async file => {
    setBusy(true)
    const body = new FormData()
    body.append('file', file)
    try { afterFile(await api.upload(`/documents/${idRef.current}/file/`, body, { confirmPublic: published })); toast('Arquivo PDF validado e guardado em área privada.') }
    catch (error) { setErrors(current => ({ ...current, file: error.data?.file?.join(' ') || error.message })); toast(error.message, 'error') }
    finally { setBusy(false); setPending(null); setDialog(null); if (fileInput.current) fileInput.current.value = '' }
  }
  const pickFile = event => {
    const file = event.target.files?.[0]
    if (!file) return
    setErrors(current => ({ ...current, file: undefined }))
    if (published) { setPending(file); setDialog('file-upload') } else sendFile(file)
  }
  const removeFile = async () => {
    setBusy(true)
    try { afterFile(await api.del(`/documents/${idRef.current}/file/`, { confirmPublic: published })); toast('Arquivo removido.') } catch (error) { toast(error.message, 'error') } finally { setBusy(false); setDialog(null) }
  }
  const openFile = async () => {
    try {
      const blob = await api.get(`/documents/${idRef.current}/file/`, { raw: true })
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank', 'noopener')
      window.setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (error) { toast(error.message, 'error') }
  }

  if (load.status === 'loading') return <Loading />
  if (load.status === 'error') return <Failure error={load.error} onRetry={loadDoc} title="Não foi possível abrir o documento" />
  if (!idRef.current && !can('articles.add_historicaldocument')) return <Failure error={{ message: 'Você não tem permissão para cadastrar documentos históricos.' }} />

  const indicator = {
    saving: { icon: <Loader2 size={14} className="spin" aria-hidden="true" />, text: 'Salvando…', tone: 'saving' },
    saved: { icon: null, text: save.message || 'Rascunho salvo.', tone: 'saved' },
    dirty: { icon: null, text: 'Alterações não salvas.', tone: 'dirty' },
    error: { icon: <AlertTriangle size={14} aria-hidden="true" />, text: `Falha ao salvar${save.message ? `: ${save.message}` : '.'}`, tone: 'error' },
  }[save.kind] || (dirty ? { icon: null, text: 'Alterações não salvas.', tone: 'dirty' } : null)
  const relPath = kind => (idRef.current ? `/documents/${idRef.current}/relations/${kind}/` : null)
  const relProps = { published, canWrite, confirmedRef: relConfirmed }
  const filled = key => (form[key] || '').replace(/<[^>]+>/g, '').trim().length > 0
  const input = (key, label, { hint, max, type = 'text', rows } = {}) => (
    <Field label={label} htmlFor={`doc-${key}`} hint={hint} error={errors[key]}>
      {rows ? <textarea id={`doc-${key}`} rows={rows} value={form[key] ?? ''} disabled={!canWrite} onChange={e => change(key, e.target.value)} maxLength={max} />
        : <input id={`doc-${key}`} type={type} value={form[key] ?? ''} disabled={!canWrite} onChange={e => change(key, e.target.value)} maxLength={max} />}
    </Field>
  )
  const select = (key, label, options, hint) => (
    <Field label={label} htmlFor={`doc-${key}`} hint={hint} error={errors[key]}>
      <select id={`doc-${key}`} value={form[key] ?? ''} disabled={!canWrite} onChange={e => change(key, e.target.value)}>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </Field>
  )
  const linkField = (key, label, kind, hint) => (
    <Field label={label} hint={hint} error={errors[key]}>
      <div className="adm-doc-link">
        {links[key] ? <span className="adm-doc-link-item"><b>{links[key].title}</b>{links[key].subtitle && <small> · {links[key].subtitle}</small>}</span> : <span className="adm-muted">Nenhum vínculo.</span>}
        {canWrite && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setDialog(`link:${key}:${kind}`)}>{links[key] ? 'Trocar' : 'Vincular'}</button>}
        {canWrite && links[key] && <button type="button" className="adm-btn adm-btn-ghost" aria-label={`Remover vínculo: ${label}`} onClick={() => { change(key, null); setLinks(l => ({ ...l, [key]: null })) }}><X size={14} aria-hidden="true" /></button>}
      </div>
    </Field>
  )
  const richTabs = (list, active, setActive, label) => (
    <>
      <div className="adm-tabs" role="tablist" aria-label={label}>
        {list.map(([key, text]) => <button key={key} type="button" role="tab" aria-selected={active === key} className={active === key ? 'is-active' : ''} onClick={() => setActive(key)}>{text}{filled(key) && <i aria-label=" (preenchida)" />}</button>)}
      </div>
      {errors[active] && <p className="adm-form-error" role="alert">{errors[active]}</p>}
      <Suspense fallback={<div className="adm-editor adm-editor-loading" />}>
        <RichEditor key={`${active}-${editorKey}`} value={form[active]} onChange={html => change(active, html)} disabled={!canWrite} />
      </Suspense>
    </>
  )
  const check = doc?.rights_check || {}
  const linkDialog = dialog?.startsWith('link:') ? dialog.split(':') : null

  return (
    <>
      <PageHeader
        title={idRef.current ? 'Editar documento histórico' : 'Novo documento histórico'}
        subtitle={doc ? `Última alteração em ${fmtDateTime(doc.updated_at)}` : 'Preencha a ficha e salve como rascunho quando quiser. Nada é publicado automaticamente.'}
        actions={<>
          {indicator && <span className={`adm-save adm-save-${indicator.tone}`} role="status" aria-live="polite">{indicator.icon}{indicator.text}</span>}
          {doc && <Badge tone={statusTone(doc.status)}>{STATUS_LABELS[doc.status]}</Badge>}
          {doc?.public_url && <a className="adm-btn adm-btn-ghost" href={doc.public_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" /> Ver no site</a>}
        </>}
      />
      {backup && <Notice tone="info" actions={<div className="adm-notice-actions"><button className="adm-btn adm-btn-ghost" onClick={restoreBackup}>Recuperar</button><button className="adm-btn adm-btn-ghost" onClick={discardBackup}>Descartar</button></div>}>Há alterações não salvas deste documento guardadas neste navegador ({fmtDateTime(backup.savedAt)}). Deseja recuperá-las?</Notice>}
      {conflict && <Notice tone="error" actions={<div className="adm-notice-actions"><button className="adm-btn adm-btn-ghost" onClick={reloadFromServer}>Carregar versão do servidor</button><button className="adm-btn adm-btn-danger-ghost" onClick={overwrite}>Manter as minhas alterações</button></div>}>{conflict.message}</Notice>}
      {published && !canPublish && <Notice tone="info">Este documento está publicado. Somente quem tem permissão de publicação pode alterá-lo.</Notice>}
      {!published && !canWrite && idRef.current && <Notice tone="info">Você pode visualizar este documento, mas não tem permissão para alterá-lo.</Notice>}

      <div className="adm-tabs adm-doc-sections" role="tablist" aria-label="Seções da ficha do documento">
        {SECTIONS.map(([key, label], index) => <button key={key} type="button" role="tab" aria-selected={section === key} className={section === key ? 'is-active' : ''} onClick={() => setSection(key)}>{index + 1}. {label}</button>)}
      </div>

      <div className="adm-doc-body">
        {section === 'ident' && <>
          <Card title="1. Identificação">
            <Field label="Título" htmlFor="doc-title" error={errors.title}><input id="doc-title" className="adm-input-title" value={form.title} disabled={!canWrite} onChange={e => change('title', e.target.value)} maxLength={220} /></Field>
            {input('original_title', 'Título original', { max: 300, hint: 'Na língua e grafia do documento, quando conhecido.' })}
            {input('alternative_titles', 'Títulos alternativos', { rows: 2, hint: 'Um por linha. Entram na pesquisa.' })}
            <Field label="Endereço na URL" htmlFor="doc-slug" error={errors.slug} hint={published ? 'Atenção: alterar o endereço de um documento publicado quebra os links existentes.' : 'Deixe em branco para gerar a partir do título.'}><input id="doc-slug" value={form.slug} disabled={!canWrite} onChange={e => change('slug', e.target.value)} maxLength={220} /></Field>
            <Field label="Tipo de documento" htmlFor="doc-type" error={errors.doc_type} hint="Obrigatório para publicar. Novos tipos são cadastrados em “Tipos de documento”.">
              <select id="doc-type" value={form.doc_type || ''} disabled={!canWrite} onChange={e => change('doc_type', e.target.value)}><option value="">Selecione</option>{types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            </Field>
            {input('original_language', 'Idioma original', { max: 60, hint: 'Ex.: latim, grego koiné, alemão, português.' })}
            {select('authorship', 'Autoria', AUTHORSHIP, 'Distingue autoria conhecida, atribuída, coletiva ou desconhecida. Não presuma autorias.')}
            {input('author_name', 'Autoria (como registrada)', { max: 200, hint: 'Vazio quando desconhecida.' })}
            {linkField('author_person', 'Personagem autor', 'people', 'Opcional: vincula o documento ao perfil do personagem (aparece reciprocamente).')}
            <Field label="Resumo" htmlFor="doc-summary" error={errors.summary} hint={`${form.summary.length}/600 caracteres. Obrigatório para publicar; aparece nos cartões e na pesquisa.`}><textarea id="doc-summary" rows={3} value={form.summary} disabled={!canWrite} onChange={e => change('summary', e.target.value)} maxLength={600} /></Field>
          </Card>
          <Card title="Publicação, destaque e buscadores">
            <label className="adm-check"><input type="checkbox" checked={form.featured} disabled={!canWrite} onChange={e => change('featured', e.target.checked)} /> Documento em destaque na página Documentos e na Home</label>
            {input('seo_title', 'Título para buscadores', { max: 60, hint: `${form.seo_title.length}/60` })}
            {input('seo_description', 'Descrição para buscadores', { max: 160, rows: 2, hint: `${form.seo_description.length}/160` })}
            {idRef.current && <button className="adm-btn adm-btn-ghost" onClick={() => setDialog('revisions')}><History size={15} aria-hidden="true" /> Versões anteriores</button>}
          </Card>
        </>}

        {section === 'class' && <Card title="2. Classificação histórica">
          <HistoricalDateInput prefix="start" label="Data do documento" form={form} onChange={change} disabled={!canWrite} errors={errors} />
          <HistoricalDateInput prefix="end" label="Fim do intervalo (quando a data é um período)" form={form} onChange={change} disabled={!canWrite} errors={errors} />
          <Field label="Período histórico" htmlFor="doc-period" error={errors.period}>
            <select id="doc-period" value={form.period || ''} disabled={!canWrite} onChange={e => change('period', e.target.value)}><option value="">Sem período</option>{periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </Field>
          <div className="adm-label">Áreas de conhecimento</div>
          {areas.length === 0 ? <p className="adm-muted">Nenhuma área cadastrada.</p> : <div className="adm-chips-check">{areas.map(a => (
            <label key={a.id} className="adm-check"><input type="checkbox" checked={form.areas.includes(a.id)} disabled={!canWrite} onChange={e => change('areas', e.target.checked ? [...form.areas, a.id] : form.areas.filter(x => x !== a.id))} /> {a.name}</label>
          ))}</div>}
          {input('place_of_origin', 'Local de origem', { max: 160 })}
          {linkField('origin_event', 'Evento de origem', 'events', 'Opcional: o evento histórico em que o documento foi produzido (aparece reciprocamente no evento).')}
          {select('citation_unit', 'Unidade de citação', [{ value: '', label: 'Não informada' }, ...opts(LOCATORS)], 'Como o documento é citado (prepara o futuro sistema de citações).')}
          {select('numbering', 'Numeração dos textos', NUMBERING, 'Preserve a numeração original; identifique a numeração editorial acrescentada.')}
        </Card>}

        {section === 'editorial' && <Card title="3. Conteúdo editorial">
          <p className="adm-muted">Seções opcionais: só aparecem no site quando preenchidas. Distinga fatos documentados, interpretações historiográficas e posições teológicas; o documento não deve ser alterado para se ajustar à orientação do portal.</p>
          {richTabs(EDITORIAL, edTab, setEdTab, 'Seções editoriais')}
        </Card>}

        {section === 'prov' && <Card title="4. Procedência e acervo">
          <p className="adm-muted">Registre o acervo de onde a informação foi obtida. Nenhuma importação automática é feita; a autorização de reprodução não é presumida.</p>
          {input('repository', 'Instituição responsável', { max: 200 })}
          {select('repository_kind', 'Tipo de instituição', REPOSITORY_KINDS)}
          {input('collection', 'Coleção ou fundo', { max: 200 })}
          {input('shelfmark', 'Código, cota ou identificador', { max: 120 })}
          {input('source_url', 'Página oficial do documento', { type: 'url', max: 600, hint: 'Ativa o botão “Consultar documento no acervo original”.' })}
          {input('rights_page_url', 'Página de direitos e permissões do acervo', { type: 'url', max: 600 })}
          {input('accessed_on', 'Data de acesso', { type: 'date', hint: 'Obrigatória para publicar quando há página oficial.' })}
          {input('consulted_edition', 'Edição consultada', { max: 300 })}
          {input('required_credit', 'Crédito obrigatório', { max: 300 })}
          {input('provenance_notes', 'Observações sobre a procedência', { rows: 3 })}
        </Card>}

        {section === 'rights' && <>
          <Notice tone="info">Cada aspecto tem direitos próprios. O site só exibe o texto original, a imagem de reprodução, a transcrição, a tradução ou o download quando a situação permite uso, a data de verificação está preenchida e há comprovação (link da licença ou evidência). O seletor sozinho não é prova jurídica: registre a evidência.</Notice>
          {ASPECTS.map(([p, label]) => {
            const c = check[p]
            return (
              <Card key={p} title={label}>
                {c && <p className={c.public ? 'adm-doc-rights-ok' : 'adm-doc-rights-pending'}>{c.public ? <><CheckCircle2 size={15} aria-hidden="true" /> Exibição pública permitida (última gravação).</> : <><AlertTriangle size={15} aria-hidden="true" /> Não será exibido publicamente{c.missing?.length ? `: ${c.missing.join('; ')}` : '.'}</>}</p>}
                {select(`${p}_rights`, 'Situação dos direitos', RIGHTS)}
                {input(`${p}_license`, 'Licença (nome e versão)', { max: 120 })}
                {input(`${p}_license_url`, 'Link da licença', { type: 'url', max: 600 })}
                {input(`${p}_credit`, 'Crédito exigido', { max: 300 })}
                {input(`${p}_evidence`, 'Evidência da autorização ou da situação', { rows: 2, hint: 'Onde e como a situação foi verificada (não aparece no site).' })}
                {input(`${p}_verified_on`, 'Data da verificação', { type: 'date' })}
              </Card>
            )
          })}
        </>}

        {section === 'texts' && <>
          <Card title="6. Transcrição e tradução">
            <p className="adm-muted">Campos independentes e opcionais. Nada deve ser inventado: transcreva e traduza somente a partir de edições identificadas. Preserve a numeração original. Cada texto só aparece no site com direitos verificados (seção 5).</p>
            {richTabs(TEXTS, txTab, setTxTab, 'Textos do documento')}
          </Card>
          <Card title="Identificação da transcrição">
            {input('transcription_author', 'Responsável pela transcrição', { max: 200 })}
            {input('transcription_edition', 'Edição utilizada', { max: 300 })}
            {input('transcription_institution', 'Instituição', { max: 200 })}
            {linkField('transcription_reference', 'Referência bibliográfica', 'references')}
            {input('transcription_version', 'Data ou versão', { max: 80 })}
          </Card>
          <Card title="Identificação da tradução">
            {select('translation_kind', 'Natureza da tradução', TRANSLATION_KINDS, 'Obrigatória para publicar quando há tradução. A tradução própria do portal aparece identificada como tal.')}
            {input('translation_author', 'Tradutor', { max: 200 })}
            {input('translation_edition', 'Edição utilizada', { max: 300 })}
            {input('translation_institution', 'Instituição', { max: 200 })}
            {linkField('translation_reference', 'Referência bibliográfica', 'references')}
            {input('translation_version', 'Data ou versão', { max: 80 })}
          </Card>
        </>}

        {section === 'files' && <>
          <Card title="Arquivo PDF (opcional)">
            <p className="adm-muted">O arquivo fica em área privada, fora da pasta pública de mídia. Só pode ser visualizado ou baixado no site com o documento publicado, a opção abaixo marcada e os direitos do aspecto “Arquivo para download” verificados. Limite: 25 MB; somente PDF sem conteúdo ativo (JavaScript, anexos, formulários).</p>
            {!idRef.current && <Notice tone="info">Salve o rascunho antes de enviar o arquivo.</Notice>}
            {doc?.file_info ? (
              <div className="adm-doc-file">
                <FileText size={22} aria-hidden="true" />
                <div><b>{doc.file_info.name}</b><small>{formatBytes(doc.file_info.size)} · SHA-256 {doc.file_info.sha256.slice(0, 12)}… · {doc.file_info.public ? 'disponível no site' : 'não disponível no site'}</small></div>
                <button type="button" className="adm-btn adm-btn-ghost" onClick={openFile}>Conferir</button>
                {canWrite && <button type="button" className="adm-btn adm-btn-danger-ghost" disabled={busy} onClick={() => setDialog('file-remove')}>Remover</button>}
              </div>
            ) : idRef.current && <p className="adm-muted">Nenhum arquivo enviado.</p>}
            {idRef.current && canWrite && <>
              <input ref={fileInput} type="file" accept="application/pdf,.pdf" hidden onChange={pickFile} />
              <button type="button" className="adm-btn adm-btn-ghost" disabled={busy} onClick={() => fileInput.current?.click()}>{busy ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <Upload size={15} aria-hidden="true" />} {doc?.file_info ? 'Substituir PDF' : 'Enviar PDF'}</button>
            </>}
            {errors.file && <p className="adm-form-error" role="alert">{errors.file}</p>}
            <label className="adm-check"><input type="checkbox" checked={form.file_enabled} disabled={!canWrite || !doc?.file_info} onChange={e => change('file_enabled', e.target.checked)} /> Permitir visualização e download no site (sujeito aos direitos verificados)</label>
          </Card>
          <Card title="Imagem do documento">
            <div className="adm-cover-row">
              {form.cover_asset && coverUrl ? <img src={coverUrl} alt="" className="adm-event-cover" /> : <span className="adm-cover-empty"><ImageIcon size={22} aria-hidden="true" />Sem imagem</span>}
              <div>
                <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setDialog('cover')} disabled={!canWrite || !can('articles.view_mediaasset')}>{form.cover_asset ? 'Trocar imagem' : 'Escolher ou enviar'}</button>
                {form.cover_asset && canWrite && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => { change('cover_asset', null); setCoverUrl('') }}>Remover</button>}
              </div>
            </div>
            {select('image_kind', 'Natureza da imagem', IMAGE_KINDS, 'Ilustrações e representações nunca devem parecer o documento autêntico. Original, reprodução e fac-símile exigem direitos de imagem verificados para aparecer.')}
            {input('cover_alt', 'Texto alternativo', { max: 220 })}
            {input('cover_credit', 'Crédito', { max: 240 })}
            {input('cover_source', 'Procedência da imagem', { max: 300, hint: 'Acervo, coleção ou fonte da reprodução.' })}
          </Card>
        </>}

        {section === 'refs' && <Card title="8. Referências acadêmicas">
          <p className="adm-muted">Seção final “Referências bibliográficas e fontes”: distinga o documento estudado, as fontes primárias, as obras citadas, as edições e traduções utilizadas e as leituras complementares acadêmicas. Cada fonte é cadastrada uma única vez e reutilizada; o localizador e a nota valem só para este documento.</p>
          {idRef.current ? <RelationsEditor {...relProps} path={relPath('references')} lookup="references" addLabel="Adicionar fonte" emptyText="Nenhuma fonte associada." createHref={can('articles.add_academicreference') ? '/painel-admin/referencias?novo=1' : undefined} extras={[{ key: 'role', label: 'Tipo de uso', type: 'select', options: REF_ROLES }, { key: 'locator_kind', label: 'Localizador', type: 'select', options: LOCATOR_OPTIONS }, { key: 'locator', label: 'Localização', type: 'text', maxLength: 120 }]} /> : <p className="adm-muted">Salve o rascunho para associar fontes.</p>}
        </Card>}

        {section === 'books' && <Card title="9. Leituras complementares (livros recomendados)">
          <p className="adm-muted">Somente livros já cadastrados pelo administrador, com os avisos de afiliado. Aparecem separados das fontes acadêmicas, sem preços ou avaliações.</p>
          {idRef.current ? <RelationsEditor {...relProps} path={relPath('books')} lookup="books" addLabel="Adicionar livro" emptyText="Nenhum livro associado." /> : <p className="adm-muted">Salve o rascunho para associar livros.</p>}
        </Card>}

        {section === 'rel' && <Card title="10. Conteúdos relacionados">
          {idRef.current ? <>
            <p className="adm-muted">As relações aparecem também nas páginas dos personagens, eventos e termos associados.</p>
            <div className="adm-label">Documentos relacionados</div>
            <RelationsEditor {...relProps} path={relPath('documents')} lookup="documents" excludeId={idRef.current} unique addLabel="Adicionar documento" emptyText="Nenhum documento relacionado." />
            <div className="adm-label">Personagens</div>
            <RelationsEditor {...relProps} path={relPath('people')} lookup="people" addLabel="Adicionar personagem" emptyText="Nenhum personagem relacionado." />
            <div className="adm-label">Eventos</div>
            <RelationsEditor {...relProps} path={relPath('events')} lookup="events" addLabel="Adicionar evento" emptyText="Nenhum evento relacionado." />
            <div className="adm-label">Termos do glossário</div>
            <RelationsEditor {...relProps} path={relPath('terms')} lookup="glossary" addLabel="Adicionar termo" emptyText="Nenhum termo relacionado." />
            <div className="adm-label">Artigos</div>
            <RelationsEditor {...relProps} path={relPath('articles')} lookup="articles" addLabel="Adicionar artigo" emptyText="Nenhum artigo relacionado." />
            <div className="adm-label">Temas</div>
            <RelationsEditor {...relProps} path={relPath('themes')} lookup="themes" addLabel="Adicionar tema" emptyText="Nenhum tema relacionado." />
          </> : <p className="adm-muted">Salve o rascunho para associar conteúdos.</p>}
        </Card>}
      </div>

      <div className="adm-actionbar adm-doc-actionbar">
        <button className="adm-btn adm-btn-ghost" onClick={() => setDialog('preview')} disabled={!form.title.trim()}><Eye size={16} aria-hidden="true" /> Pré-visualizar</button>
        <span className="adm-spacer" />
        {canWrite && <button className="adm-btn adm-btn-ghost" onClick={saveManual} disabled={save.kind === 'saving' || (!dirty && Boolean(idRef.current))}><Save size={16} aria-hidden="true" /> {published ? 'Salvar alterações' : 'Salvar rascunho'}</button>}
        {canPublish && !published && <button className="adm-btn adm-btn-primary" onClick={() => setDialog('publish')} disabled={!form.title.trim()}><Globe size={16} aria-hidden="true" /> Publicar</button>}
        {canPublish && published && <button className="adm-btn adm-btn-danger-ghost" onClick={() => setDialog('unpublish')}><EyeOff size={16} aria-hidden="true" /> Despublicar</button>}
      </div>

      {linkDialog && <Modal title="Vincular registro" onClose={() => setDialog(null)} size="md">
        <LookupSearch kind={linkDialog[2]} onClose={() => setDialog(null)} onPick={item => { change(linkDialog[1], item.id); setLinks(l => ({ ...l, [linkDialog[1]]: item })); setDialog(null) }} itemState={item => (item.id === form[linkDialog[1]] ? { disabled: true, label: 'Vinculado' } : { disabled: false, label: 'Vincular' })} />
      </Modal>}
      {dialog === 'cover' && <MediaPicker onClose={() => setDialog(null)} onSelect={asset => { setForm(current => ({ ...current, cover_asset: asset.id, cover_alt: current.cover_alt || asset.alt_text, cover_credit: current.cover_credit || asset.credit })); setCoverUrl(asset.url); setVersion(v => v + 1); setDialog(null) }} />}
      {dialog === 'save-published' && <ConfirmDialog title="Atualizar conteúdo público" confirmLabel="Atualizar documento publicado" busy={busy} onConfirm={confirmSavePublished} onCancel={() => setDialog(null)}>Este documento está <b>publicado</b>. Ao confirmar, as alterações ficarão visíveis imediatamente para todos os leitores.</ConfirmDialog>}
      {dialog === 'file-upload' && pending && <ConfirmDialog title="Substituir arquivo público" confirmLabel="Enviar arquivo" busy={busy} onConfirm={() => sendFile(pending)} onCancel={() => { setPending(null); setDialog(null); if (fileInput.current) fileInput.current.value = '' }}>Este documento está <b>publicado</b>. O arquivo <b>{pending.name}</b> substituirá o atual imediatamente (a disponibilidade no site continua sujeita aos direitos verificados).</ConfirmDialog>}
      {dialog === 'file-remove' && <ConfirmDialog title="Remover arquivo" tone="danger" confirmLabel="Remover arquivo" busy={busy} onConfirm={removeFile} onCancel={() => setDialog(null)}>O arquivo PDF será removido da área privada{published ? ' e deixará de estar disponível no site' : ''}. Esta ação não pode ser desfeita; a ficha do documento é preservada.</ConfirmDialog>}
      {dialog === 'publish' && <ConfirmDialog title="Publicar documento" confirmLabel="Publicar agora" busy={busy} onConfirm={doPublish} onCancel={() => setDialog(null)}>Publicar <b>{form.title}</b>? {dirty ? 'As alterações pendentes serão salvas antes. ' : ''}São exigidos título, resumo, tipo, conteúdo editorial ou página oficial (com data de acesso) e a identificação de transcrição e tradução, quando houver. Textos, imagens e arquivo com direitos pendentes continuam ocultos no site.</ConfirmDialog>}
      {dialog === 'unpublish' && <ConfirmDialog title="Despublicar documento" tone="danger" confirmLabel="Despublicar" busy={busy} onConfirm={doUnpublish} onCancel={() => setDialog(null)}>O documento deixará de aparecer no site e voltará para rascunho. O endereço atual será preservado.</ConfirmDialog>}
      {dialog === 'preview' && <PreviewOverlay form={form} id={idRef.current} onClose={() => setDialog(null)} />}
      {dialog === 'revisions' && <RevisionsModal id={idRef.current} published={published} canRestore={canWrite} onClose={() => setDialog(null)} onRestored={async () => { setDialog(null); await loadDoc(); toast('Versão restaurada.') }} />}
    </>
  )
}

function PreviewOverlay({ form, id, onClose }) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  useEffect(() => {
    api.post('/documents/preview/', { ...toPayload(form), id }).then(data => setState({ status: 'ready', data, error: null })).catch(error => setState({ status: 'error', data: null, error }))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const esc = event => { if (event.key === 'Escape') onClose() }; document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc) }, [onClose])
  const hidden = state.data ? Object.values(state.data.rights_check || {}).filter(c => !c.public).map(c => c.label) : []
  return (
    <div className="adm-preview" role="dialog" aria-modal="true" aria-label="Pré-visualização do documento">
      <div className="adm-preview-bar"><b>Pré-visualização</b><span>Como o documento aparecerá no site, com as mesmas regras de direitos. Nada foi publicado.{hidden.length ? ` Sem direitos verificados: ${hidden.join(', ')}.` : ''}</span><button className="adm-btn adm-btn-primary" onClick={onClose} autoFocus>Fechar</button></div>
      <div className="adm-preview-body">
        {state.status === 'loading' && <Loading />}
        {state.status === 'error' && <Failure error={state.error} />}
        {state.status === 'ready' && <DocumentProfile doc={state.data} preview />}
      </div>
    </div>
  )
}

function RevisionsModal({ id, published, canRestore, onClose, onRestored }) {
  const toast = useToast()
  const [state, setState] = useState({ status: 'loading', rows: [], error: null })
  const [target, setTarget] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.get(`/documents/${id}/revisions/`).then(rows => setState({ status: 'ready', rows, error: null })).catch(error => setState({ status: 'error', rows: [], error })) }, [id])
  const KIND = { manual: 'Salvamento manual', autosave: 'Salvamento automático', publish: 'Publicação', restore: 'Antes de restaurar' }
  const restore = async () => {
    setBusy(true)
    try { await api.post(`/documents/${id}/revisions/${target.id}/restore/`, {}, { confirmPublic: published }); onRestored() } catch (error) { toast(error.message, 'error'); setTarget(null) } finally { setBusy(false) }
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
