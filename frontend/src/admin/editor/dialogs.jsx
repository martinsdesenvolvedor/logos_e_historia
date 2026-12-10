import { useEffect, useState } from 'react'
import { api } from '../adminApi'
import { Field, Modal } from '../ui'
import { DuplicateNotice, ReferenceFields, blankReference, useReferenceSave } from '../ReferenceFields'
import { citationLabel } from '../../lib/editorialRules'

const Foot = ({ onClose, submitLabel, disabled, extra }) => (
  <div className="adm-modal-foot-inline"><button type="button" className="adm-btn adm-btn-ghost" onClick={onClose}>Cancelar</button>{extra}<button className="adm-btn adm-btn-primary" disabled={disabled}>{submitLabel}</button></div>
)

export function PromptDialog({ title, fields, initial, submitLabel = 'Aplicar', onSubmit, onClose, extra, note }) {
  const [values, setValues] = useState(initial)
  const [error, setError] = useState('')
  const submit = event => {
    event.preventDefault()
    const result = onSubmit(values)
    if (typeof result === 'string') setError(result)
  }
  return (
    <Modal title={title} size="sm" onClose={onClose}>
      <form onSubmit={submit} className="adm-form">
        {note && <p className="adm-note">{note}</p>}
        {fields.map((field, index) => (
          <Field key={field.name} label={field.label} htmlFor={`pd-${field.name}`} hint={field.hint}>
            <input id={`pd-${field.name}`} data-autofocus={index === 0 ? '' : undefined} value={values[field.name] || ''} placeholder={field.placeholder} maxLength={field.maxLength || 300} onChange={event => setValues(current => ({ ...current, [field.name]: event.target.value }))} required={field.required} />
          </Field>
        ))}
        {error && <p className="adm-form-error" role="alert">{error}</p>}
        <Foot onClose={onClose} submitLabel={submitLabel} extra={extra} />
      </form>
    </Modal>
  )
}

export const TABLE_LIMITS = { rows: 30, cols: 10 }

export function TableDialog({ onClose, onInsert }) {
  const [form, setForm] = useState({ rows: '3', cols: '3', header: true })
  const number = (name, max) => Math.min(max, Math.max(1, Math.round(Number(form[name]) || 1)))
  const submit = event => { event.preventDefault(); onInsert({ rows: number('rows', TABLE_LIMITS.rows), cols: number('cols', TABLE_LIMITS.cols), header: form.header }) }
  return (
    <Modal title="Inserir tabela" size="sm" onClose={onClose}>
      <form onSubmit={submit} className="adm-form">
        <div className="adm-pair">
          <Field label="Linhas" htmlFor="tb-rows" hint={`De 1 a ${TABLE_LIMITS.rows}.`}><input id="tb-rows" data-autofocus="" type="number" min="1" max={TABLE_LIMITS.rows} required value={form.rows} onChange={e => setForm(f => ({ ...f, rows: e.target.value }))} /></Field>
          <Field label="Colunas" htmlFor="tb-cols" hint={`De 1 a ${TABLE_LIMITS.cols}.`}><input id="tb-cols" type="number" min="1" max={TABLE_LIMITS.cols} required value={form.cols} onChange={e => setForm(f => ({ ...f, cols: e.target.value }))} /></Field>
        </div>
        <label className="adm-check"><input type="checkbox" checked={form.header} onChange={e => setForm(f => ({ ...f, header: e.target.checked }))} /> Primeira linha é cabeçalho</label>
        <Foot onClose={onClose} submitLabel="Inserir" />
      </form>
    </Modal>
  )
}

/** Escolha de uma Referência acadêmica já cadastrada (ou cadastro de uma nova, com a permissão correspondente). */
function SourcePicker({ value, onChange, canAdd, optional, onCreating }) {
  const [term, setTerm] = useState('')
  const [state, setState] = useState({ rows: [], error: '' })
  const [form, setForm] = useState(null)
  const { state: saving, save, reset } = useReferenceSave()
  useEffect(() => {
    if (value || form) return undefined
    let alive = true
    const timer = setTimeout(() => {
      api.get(`/references/?page=1&page_size=8&search=${encodeURIComponent(term)}`)
        .then(data => { if (alive) setState({ rows: data.results || data, error: '' }) })
        .catch(error => { if (alive) setState({ rows: [], error: error.status === 403 ? 'Sua conta não tem acesso às Referências acadêmicas.' : 'Não foi possível pesquisar as referências.' }) })
    }, 250)
    return () => { alive = false; clearTimeout(timer) }
  }, [term, value, form])
  useEffect(() => { onCreating?.(Boolean(form)) }, [form]) // eslint-disable-line react-hooks/exhaustive-deps

  const create = async confirmDistinct => {
    const ref = await save(null, form, { confirmDistinct })
    if (ref) { setForm(null); onChange(ref) }
  }
  const useExisting = async summary => {
    try { const full = await api.get(`/references/${summary.id}/`); reset(); setForm(null); onChange(full) } catch { /* mantém o aviso */ }
  }

  if (value) {
    return <div className="adm-source"><div><b>{value.title}</b><small>{[value.authors, value.year].filter(Boolean).join(' · ') || 'Sem autor e ano cadastrados'}</small></div><button type="button" className="adm-btn adm-btn-ghost" onClick={() => onChange(null)}>Trocar</button></div>
  }
  if (form) {
    return (
      <fieldset className="adm-source-new">
        <legend>Nova referência acadêmica</legend>
        <ReferenceFields values={form} set={(name, v) => setForm(current => ({ ...current, [name]: v }))} errors={saving.errors} idPrefix="ref" />
        {saving.message && !saving.existing.length && !saving.similar.length && <p className="adm-form-error" role="alert">{saving.message}</p>}
        <DuplicateNotice state={saving} busy={saving.busy} onUse={useExisting} onConfirmDistinct={() => create(true)} />
        <div className="adm-modal-foot-inline"><button type="button" className="adm-btn adm-btn-ghost" onClick={() => { setForm(null); reset() }}>Voltar à pesquisa</button><button type="button" className="adm-btn adm-btn-primary" disabled={saving.busy || !form.title.trim()} onClick={() => create(false)}>{saving.busy ? 'Salvando…' : 'Cadastrar referência'}</button></div>
      </fieldset>
    )
  }
  return (
    <div className="adm-source-search">
      <Field label={optional ? 'Fonte (opcional)' : 'Fonte citada'} htmlFor="ref-search"><input id="ref-search" data-autofocus={optional ? undefined : ''} value={term} placeholder="Pesquise por autor, título ou ano" onChange={e => setTerm(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }} /></Field>
      {state.error && <p className="adm-form-error" role="alert">{state.error}</p>}
      <ul className="adm-source-list">
        {state.rows.map(ref => <li key={ref.id}><button type="button" onClick={() => onChange(ref)}><b>{ref.title}</b><small>{[ref.authors, ref.year].filter(Boolean).join(' · ')}</small></button></li>)}
        {!state.error && !state.rows.length && <li><small>Nenhuma referência encontrada.</small></li>}
      </ul>
      {canAdd && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => { reset(); setForm(blankReference(term)) }}>Cadastrar nova referência</button>}
    </div>
  )
}

function useReference(refId) {
  const [ref, setRef] = useState(null)
  useEffect(() => {
    if (!refId) return undefined
    let alive = true
    api.get(`/references/${refId}/`).then(data => { if (alive) setRef(data) }).catch(() => {})
    return () => { alive = false }
  }, [refId])
  return [ref, setRef]
}

function Locators({ form, set }) {
  return (
    <>
      <div className="adm-pair">
        <Field label="Página inicial" htmlFor="ct-page"><input id="ct-page" value={form.page} maxLength="20" onChange={e => set('page', e.target.value)} /></Field>
        <Field label="Página final" htmlFor="ct-end"><input id="ct-end" value={form.pageEnd} maxLength="20" onChange={e => set('pageEnd', e.target.value)} /></Field>
      </div>
      <Field label="Capítulo, seção ou outro localizador" htmlFor="ct-loc" hint="Use o número impresso na obra, não o contador de páginas do leitor de PDF."><input id="ct-loc" value={form.locator} maxLength="80" placeholder="cap. 3, seção 2" onChange={e => set('locator', e.target.value)} /></Field>
    </>
  )
}

const CITATION_KINDS = [['indirect', 'Indireta (com suas palavras)'], ['short', 'Direta curta (até 3 linhas, com aspas)'], ['long', 'Direta longa (mais de 3 linhas, em bloco)']]

export function CitationDialog({ editing, hasSelection, canAdd, onClose, onSubmit }) {
  const [source, setSource] = useReference(editing?.refId)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ kind: 'indirect', mode: editing?.mode || 'parenthetical', page: editing?.page || '', pageEnd: editing?.pageEnd || '', locator: editing?.locator || '', text: '' })
  const set = (name, value) => setForm(current => ({ ...current, [name]: value }))
  const options = { mode: form.mode, page: form.page.trim(), pageEnd: form.pageEnd.trim(), locator: form.locator.trim() }
  const preview = source ? citationLabel(source, options) : ''
  const direct = !editing && form.kind !== 'indirect'
  const submit = event => {
    event.preventDefault()
    if (!source) return
    onSubmit({ kind: form.kind, text: form.text.trim(), attrs: { refId: String(source.id), ...options, label: preview } })
  }
  return (
    <Modal title={editing ? 'Editar citação' : 'Citação acadêmica'} size={creating ? 'lg' : undefined} onClose={onClose}>
      <form onSubmit={submit} className="adm-form">
        <SourcePicker value={source} onChange={setSource} canAdd={canAdd} onCreating={setCreating} />
        {creating ? null : <>
        {!editing && <Field label="Tipo de citação" htmlFor="ct-kind"><select id="ct-kind" value={form.kind} onChange={e => set('kind', e.target.value)}>{CITATION_KINDS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>}
        <Field label="Forma da chamada" htmlFor="ct-mode"><select id="ct-mode" value={form.mode} onChange={e => set('mode', e.target.value)}><option value="parenthetical">Entre parênteses</option><option value="narrative">Narrativa (autor no texto)</option></select></Field>
        {direct && <Field label="Trecho citado" htmlFor="ct-text" hint={hasSelection ? 'Deixe em branco para usar o texto que está selecionado.' : 'Opcional: você também pode digitar o trecho direto no artigo.'}><textarea id="ct-text" rows="3" maxLength="3000" value={form.text} onChange={e => set('text', e.target.value)} /></Field>}
        <Locators form={form} set={set} />
        {direct && !form.page.trim() && <p className="adm-note">Citação direta pede a indicação da página (ABNT NBR 10520).</p>}
        {preview && <p className="adm-preview-line"><small>Como aparecerá</small>{form.kind === 'short' && form.text ? `“${form.text}” ` : ''}{preview}</p>}
        <Foot onClose={onClose} submitLabel={editing ? 'Aplicar' : 'Inserir'} disabled={!source} />
        </>}
      </form>
    </Modal>
  )
}

export function FootnoteDialog({ editing, canAdd, onClose, onSubmit }) {
  const [source, setSource] = useReference(editing?.refId)
  const [creating, setCreating] = useState(false)
  const [cleared, setCleared] = useState(false)
  const [form, setForm] = useState({ note: editing?.note || '', page: editing?.page || '', pageEnd: editing?.pageEnd || '', locator: editing?.locator || '' })
  const set = (name, value) => setForm(current => ({ ...current, [name]: value }))
  const refId = source ? String(source.id) : (cleared ? '' : editing?.refId || '')
  const submit = event => {
    event.preventDefault()
    if (!form.note.trim() && !refId) return
    onSubmit({ note: form.note.trim(), refId, page: refId ? form.page.trim() : '', pageEnd: refId ? form.pageEnd.trim() : '', locator: refId ? form.locator.trim() : '' })
  }
  return (
    <Modal title={editing ? 'Editar nota de rodapé' : 'Nota de rodapé'} size={creating ? 'lg' : undefined} onClose={onClose}>
      <form onSubmit={submit} className="adm-form">
        {!creating && <Field label="Texto da nota" htmlFor="fn-note" hint="A numeração é automática."><textarea id="fn-note" data-autofocus="" rows="4" maxLength="1000" value={form.note} onChange={e => set('note', e.target.value)} /></Field>}
        <SourcePicker value={source} onChange={ref => { setSource(ref); setCleared(!ref) }} canAdd={canAdd} optional onCreating={setCreating} />
        {!creating && refId && <Locators form={form} set={set} />}
        {!creating && <Foot onClose={onClose} submitLabel={editing ? 'Aplicar' : 'Inserir'} disabled={!form.note.trim() && !refId} />}
      </form>
    </Modal>
  )
}
