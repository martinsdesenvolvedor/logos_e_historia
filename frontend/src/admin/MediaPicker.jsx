import { useRef, useState } from 'react'
import { ImagePlus, Search, UploadCloud } from 'lucide-react'
import { api, AdminError } from './adminApi'
import { useAdmin } from './AdminSession'
import { Empty, ListState, Modal, Pagination, fmtNumber, useAdminList, useDebounced, useToast } from './ui'

export const fmtBytes = bytes => (bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** Formulário de envio: o servidor valida o tipo real, remove metadados e converte para WebP. */
export function UploadForm({ onDone, compact }) {
  const toast = useToast()
  const input = useRef(null)
  const [fields, setFields] = useState({ alt_text: '', caption: '', credit: '', source_url: '' })
  const [file, setFile] = useState(null)
  const [state, setState] = useState({ busy: false, error: '' })
  const submit = async event => {
    event.preventDefault()
    if (!file) return
    setState({ busy: true, error: '' })
    const form = new FormData()
    form.append('file', file)
    Object.entries(fields).forEach(([k, v]) => form.append(k, v))
    try {
      const asset = await api.upload('/media/', form)
      toast(asset.duplicate ? 'Esta imagem já existia na biblioteca; ela foi reutilizada.' : 'Imagem enviada e otimizada em WebP.')
      setFile(null); setFields({ alt_text: '', caption: '', credit: '', source_url: '' })
      onDone(asset)
    } catch (error) { setState({ busy: false, error: error instanceof AdminError ? error.message : 'Falha no envio.' }); return }
    setState({ busy: false, error: '' })
  }
  const set = (key, value) => setFields(current => ({ ...current, [key]: value }))
  return (
    <form className="adm-upload" onSubmit={submit}>
      <button type="button" className={`adm-dropzone ${file ? 'has-file' : ''}`} onClick={() => input.current?.click()}>
        <UploadCloud size={26} aria-hidden="true" />
        <b>{file ? file.name : 'Escolher imagem'}</b>
        <span>{file ? fmtBytes(file.size) : 'JPEG, PNG ou WebP · até 10 MB · convertida automaticamente em WebP'}</span>
      </button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => { setFile(event.target.files?.[0] || null); setState({ busy: false, error: '' }) }} />
      <div className={compact ? '' : 'adm-two'}>
        <label className="adm-field"><span>Texto alternativo</span><input value={fields.alt_text} onChange={e => set('alt_text', e.target.value)} maxLength={220} placeholder="Descreva a imagem para leitores de tela" /></label>
        <label className="adm-field"><span>Crédito</span><input value={fields.credit} onChange={e => set('credit', e.target.value)} maxLength={200} placeholder="Autor ou instituição" /></label>
      </div>
      <div className={compact ? '' : 'adm-two'}>
        <label className="adm-field"><span>Legenda</span><input value={fields.caption} onChange={e => set('caption', e.target.value)} maxLength={300} /></label>
        <label className="adm-field"><span>Fonte (URL)</span><input type="url" value={fields.source_url} onChange={e => set('source_url', e.target.value)} placeholder="https://" /></label>
      </div>
      {state.error && <p className="adm-form-error" role="alert">{state.error}</p>}
      <button className="adm-btn adm-btn-primary" disabled={!file || state.busy}><ImagePlus size={16} aria-hidden="true" /> {state.busy ? 'Enviando e otimizando…' : 'Enviar imagem'}</button>
    </form>
  )
}

export function AssetGrid({ list, selectedId, onPick }) {
  return (
    <ListState list={list} empty={<Empty title="Nenhuma imagem na biblioteca">Envie a primeira imagem na aba “Enviar”.</Empty>}>
      <ul className="adm-assets">
        {list.rows.map(asset => (
          <li key={asset.id}>
            <button type="button" className={selectedId === asset.id ? 'is-selected' : ''} onClick={() => onPick(asset)} aria-label={`Selecionar ${asset.alt_text || asset.original_name || 'imagem'}`}>
              <img src={asset.url} alt="" loading="lazy" width={asset.width} height={asset.height} />
              <span>{asset.alt_text || asset.original_name || 'Sem texto alternativo'}</span>
              <small>{fmtNumber(asset.width)}×{fmtNumber(asset.height)} · {fmtBytes(asset.size_bytes)}</small>
            </button>
          </li>
        ))}
      </ul>
      <Pagination list={list} />
    </ListState>
  )
}

/** Seletor de imagem da biblioteca (com envio). Usado nas capas e dentro do editor. */
export function MediaPicker({ onSelect, onClose, extraParams }) {
  const { can } = useAdmin()
  const [tab, setTab] = useState('library')
  const [search, setSearch] = useState('')
  const debounced = useDebounced(search)
  const list = useAdminList('/media/', { search: debounced, ...extraParams }, { pageSize: 24, url: false }) // dentro do editor: não altera a URL
  return (
    <Modal title="Biblioteca de imagens" size="lg" onClose={onClose}>
      <div className="adm-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'library'} className={tab === 'library' ? 'is-active' : ''} onClick={() => setTab('library')}>Biblioteca</button>
        {can('articles.add_mediaasset') && <button role="tab" aria-selected={tab === 'upload'} className={tab === 'upload' ? 'is-active' : ''} onClick={() => setTab('upload')}>Enviar nova</button>}
      </div>
      {tab === 'library' ? (
        <>
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="pick-search">Pesquisar imagens</label><input id="pick-search" placeholder="Pesquisar por nome, texto alternativo ou crédito" value={search} onChange={e => setSearch(e.target.value)} /></div>
          <AssetGrid list={list} onPick={onSelect} />
        </>
      ) : <UploadForm compact onDone={onSelect} />}
    </Modal>
  )
}
