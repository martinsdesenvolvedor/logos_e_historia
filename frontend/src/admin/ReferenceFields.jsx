import { useRef, useState } from 'react'
import { AdminError, api } from './adminApi'
import { Field } from './ui'

// Formulário único da Referência acadêmica: usado na janela do editor (citação e nota de rodapé) e no módulo "Referências acadêmicas".
// Mostra só os campos que fazem sentido para o tipo escolhido (e qualquer campo já preenchido, para nada ficar escondido).
// Usa apenas os campos que existem hoje no cadastro; subtítulo, tradutor, ISBN e outros tipos dependem da migration proposta.
export const REFERENCE_KINDS = [['book', 'Livro'], ['chapter', 'Capítulo de livro'], ['article', 'Artigo científico'], ['primary', 'Fonte primária'], ['document', 'Documento'], ['web', 'Documento on-line / página'], ['other', 'Outro']]

const FIELDS = {
  authors: { label: 'Autoria', hint: 'Formato ABNT: SOBRENOME, Nome; separe vários autores com ponto e vírgula.', wide: true },
  title: { label: 'Título', hint: 'Use “: ” antes do subtítulo.', wide: true },
  container_title: { label: 'Obra, periódico ou site', wide: true },
  edition: { label: 'Edição', placeholder: '2. ed.' },
  place: { label: 'Local' },
  publisher: { label: 'Editora ou instituição' },
  year: { label: 'Ano ou data' },
  volume: { label: 'Volume' },
  pages: { label: 'Páginas da parte citada', placeholder: '10-25' },
  doi: { label: 'DOI' },
  url: { label: 'Endereço (URL)', placeholder: 'https://', type: 'url', wide: true },
  accessed_on: { label: 'Acesso em', type: 'date', hint: 'Para fontes com endereço eletrônico.' },
}

const BY_KIND = {
  book: ['authors', 'title', 'edition', 'place', 'publisher', 'year', 'volume'],
  chapter: ['authors', 'title', 'container_title', 'edition', 'place', 'publisher', 'year', 'volume', 'pages'],
  article: ['authors', 'title', 'container_title', 'year', 'volume', 'pages', 'doi', 'url', 'accessed_on'],
  primary: ['authors', 'title', 'container_title', 'edition', 'place', 'publisher', 'year', 'volume', 'pages'],
  document: ['authors', 'title', 'place', 'publisher', 'year', 'pages', 'url', 'accessed_on'],
  web: ['authors', 'title', 'container_title', 'publisher', 'year', 'url', 'accessed_on'],
  other: Object.keys(FIELDS),
}
const ORDER = Object.keys(FIELDS)

export const blankReference = (title = '') => ({ kind: 'book', title, ...Object.fromEntries(ORDER.filter(name => name !== 'title').map(name => [name, ''])) })
export const fromReference = ref => ({ kind: ref.kind || 'book', is_primary_source: Boolean(ref.is_primary_source), notes: ref.notes || '', ...Object.fromEntries(ORDER.map(name => [name, ref[name] ?? ''])) })
export const visibleFields = values => ORDER.filter(name => (BY_KIND[values.kind] || BY_KIND.other).includes(name) || String(values[name] || '').trim())
const payload = values => ({ ...values, accessed_on: values.accessed_on || null })

const fieldErrors = error => (error instanceof AdminError ? Object.fromEntries(Object.entries(error.data || {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.join(' ')])) : {})

export function ReferenceFields({ values, set, errors = {}, idPrefix = 'rf' }) {
  const shown = visibleFields(values)
  return (
    <div className="adm-ref-form">
      <Field label="Tipo de fonte" htmlFor={`${idPrefix}-kind`}>
        <select id={`${idPrefix}-kind`} value={values.kind} onChange={event => set('kind', event.target.value)}>{REFERENCE_KINDS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      </Field>
      <p className="adm-note adm-ref-note">Preencha somente o que consta na obra. Campos vazios não aparecem na referência.</p>
      {shown.map(name => {
        const field = FIELDS[name]
        return (
          <div key={name} className={field.wide ? 'adm-ref-wide' : undefined}>
            <Field label={field.label} htmlFor={`${idPrefix}-${name}`} hint={field.hint} error={errors[name]}>
              <input id={`${idPrefix}-${name}`} data-autofocus={name === 'authors' || (name === 'title' && !shown.includes('authors')) ? '' : undefined} type={field.type || 'text'} value={values[name] || ''} placeholder={field.placeholder} maxLength={name === 'url' ? 600 : 300} onChange={event => set(name, event.target.value)} />
            </Field>
          </div>
        )
      })}
    </div>
  )
}

/** Envio com proteção contra duplo clique e tratamento dos avisos de fonte idêntica ou semelhante (409 do servidor). */
export function useReferenceSave() {
  const running = useRef(false)
  const [state, setState] = useState({ busy: false, message: '', errors: {}, existing: [], similar: [] })
  const reset = () => setState({ busy: false, message: '', errors: {}, existing: [], similar: [] })
  /** Devolve a fonte salva; ou null (e o estado explica: erro, fonte idêntica já cadastrada ou semelhantes a confirmar). */
  const save = async (id, values, { confirmDistinct = false } = {}) => {
    if (running.current) return null // o primeiro envio ainda está em andamento
    if (!String(values.title || '').trim()) { setState({ busy: false, message: 'Informe o título da obra.', errors: {}, existing: [], similar: [] }); return null }
    running.current = true
    setState({ busy: true, message: '', errors: {}, existing: [], similar: [] })
    try {
      const body = { ...payload(values), ...(confirmDistinct ? { confirm_distinct: true } : {}) }
      const saved = id ? await api.patch(`/references/${id}/`, body) : await api.post('/references/', body)
      setState({ busy: false, message: '', errors: {}, existing: [], similar: [] })
      return saved
    } catch (error) {
      const data = error instanceof AdminError ? error.data : {}
      setState({
        busy: false, errors: fieldErrors(error), existing: data.code === 'duplicate_reference' ? data.existing || [] : [], similar: data.code === 'similar_reference' ? data.similar || [] : [],
        message: error.status === 409 && ['duplicate_reference', 'similar_reference'].includes(data.code) ? error.message : (Object.keys(fieldErrors(error)).length ? '' : error.message || 'Não foi possível salvar a referência.'),
      })
      return null
    } finally { running.current = false }
  }
  return { state, save, reset }
}

/** Aviso de fonte já cadastrada, com a opção de reutilizá-la, ou de confirmar que se trata de outra edição, tradução ou volume. */
export function DuplicateNotice({ state, onUse, onConfirmDistinct, busy }) {
  if (!state.existing.length && !state.similar.length) return null
  const exact = state.existing.length > 0
  const items = exact ? state.existing : state.similar
  return (
    <div className="adm-dup" role="alert">
      <b>{exact ? 'Esta fonte já está cadastrada.' : 'Há fontes semelhantes já cadastradas.'}</b>
      <p>{state.message}</p>
      <ul>
        {items.map(ref => (
          <li key={ref.id}><span>{ref.citation}</span>{onUse && <button type="button" className="adm-btn adm-btn-ghost" disabled={busy} onClick={() => onUse(ref)}>Usar esta fonte</button>}</li>
        ))}
      </ul>
      {!exact && onConfirmDistinct && <button type="button" className="adm-btn adm-btn-primary" disabled={busy} onClick={onConfirmDistinct}>É outra edição, tradução ou volume — cadastrar mesmo assim</button>}
    </div>
  )
}
