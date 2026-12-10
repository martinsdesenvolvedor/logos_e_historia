import { useEffect, useState } from 'react'
import { Search, Trash2 } from 'lucide-react'
import { api, AdminError } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { AssetGrid, UploadForm, fmtBytes } from '../MediaPicker'
import { Card, ConfirmDialog, Field, Modal, Notice, PageHeader, fmtDateTime, useAdminList, useDebounced, useToast } from '../ui'

export default function MediaPage() {
  const { can } = useAdmin()
  const [search, setSearch] = useState('')
  const debounced = useDebounced(search)
  const list = useAdminList('/media/', { search: debounced }, { pageSize: 24 })
  const [selected, setSelected] = useState(null)
  return (
    <>
      <PageHeader title="Biblioteca de mídia" subtitle="Imagens otimizadas em WebP, reutilizáveis em capas e dentro dos artigos." />
      <div className="adm-grid-media">
        {can('articles.add_mediaasset') && <Card title="Enviar imagem"><UploadForm compact onDone={() => list.reload()} /></Card>}
        <Card title="Imagens">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="media-search">Pesquisar imagens</label><input id="media-search" placeholder="Pesquisar por nome, texto alternativo, legenda ou crédito" value={search} onChange={e => setSearch(e.target.value)} /></div>
          <AssetGrid list={list} selectedId={selected?.id} onPick={asset => setSelected(asset)} />
        </Card>
      </div>
      {selected && <AssetDetail key={selected.id} summary={selected} onClose={() => setSelected(null)} onChanged={() => list.reload()} />}
    </>
  )
}

function AssetDetail({ summary, onClose, onChanged }) {
  const { can } = useAdmin()
  const toast = useToast()
  const [asset, setAsset] = useState(null)
  const [v, setV] = useState({ alt_text: summary.alt_text, caption: summary.caption, credit: summary.credit, source_url: summary.source_url })
  const [state, setState] = useState({ busy: false, error: '' })
  const [confirm, setConfirm] = useState(false)
  useEffect(() => { api.get(`/media/${summary.id}/`).then(setAsset).catch(() => {}) }, [summary.id])
  const set = (key, value) => setV(current => ({ ...current, [key]: value }))
  const save = async () => {
    setState({ busy: true, error: '' })
    try { await api.patch(`/media/${summary.id}/`, v); toast('Metadados salvos.'); onChanged(); onClose() } catch (error) { setState({ busy: false, error: error.message }) }
  }
  const remove = async () => {
    setState({ busy: true, error: '' })
    try { await api.del(`/media/${summary.id}/`); toast('Imagem excluída.'); onChanged(); onClose() } catch (error) { setConfirm(false); setState({ busy: false, error: error instanceof AdminError ? error.message : 'Falha ao excluir.' }) }
  }
  const usage = asset?.usage
  const inUse = usage && Object.values(usage).some(Boolean)
  return (
    <Modal title="Detalhes da imagem" size="lg" onClose={onClose} footer={<>
      {can('articles.delete_mediaasset') && <button className="adm-btn adm-btn-danger-ghost" onClick={() => setConfirm(true)} disabled={Boolean(inUse)} title={inUse ? 'Em uso: remova das capas e textos antes' : 'Excluir'}><Trash2 size={15} aria-hidden="true" /> Excluir</button>}
      <button className="adm-btn adm-btn-ghost" onClick={onClose}>Fechar</button>
      {can('articles.change_mediaasset') && <button className="adm-btn adm-btn-primary" disabled={state.busy} onClick={save}>{state.busy ? 'Salvando…' : 'Salvar'}</button>}
    </>}>
      <div className="adm-asset-detail">
        <img src={summary.url} alt={summary.alt_text || ''} />
        <div>
          <dl className="adm-meta"><div><dt>Dimensões</dt><dd>{summary.width}×{summary.height}</dd></div><div><dt>Tamanho</dt><dd>{fmtBytes(summary.size_bytes)} (WebP)</dd></div><div><dt>Enviada em</dt><dd>{fmtDateTime(summary.created_at)}{summary.uploaded_by_name ? ` por ${summary.uploaded_by_name}` : ''}</dd></div><div><dt>Arquivo original</dt><dd>{summary.original_name || '—'}</dd></div></dl>
          {usage && <Notice tone={inUse ? 'info' : 'info'}>{inUse ? `Em uso: ${usage.article_covers} capa(s) de artigo, ${usage.theme_covers} capa(s) de tema, ${usage.book_covers || 0} capa(s) de livro, ${usage.person_portraits || 0} retrato(s) de personagem, ${usage.period_images || 0} imagem(ns) de período e ${(usage.article_content || 0) + (usage.person_content || 0)} texto(s) com a imagem${usage.ad_creatives ? ` e ${usage.ad_creatives} peça(s) publicitária(s)` : ''}.` : 'Esta imagem não está em uso e pode ser excluída.'}</Notice>}
          {state.error && <p className="adm-form-error" role="alert">{state.error}</p>}
          <Field label="Texto alternativo" htmlFor="as-alt"><input id="as-alt" value={v.alt_text} onChange={e => set('alt_text', e.target.value)} maxLength={220} disabled={!can('articles.change_mediaasset')} /></Field>
          <Field label="Legenda" htmlFor="as-cap"><input id="as-cap" value={v.caption} onChange={e => set('caption', e.target.value)} maxLength={300} disabled={!can('articles.change_mediaasset')} /></Field>
          <div className="adm-two"><Field label="Crédito" htmlFor="as-cred"><input id="as-cred" value={v.credit} onChange={e => set('credit', e.target.value)} maxLength={200} disabled={!can('articles.change_mediaasset')} /></Field><Field label="Fonte (URL)" htmlFor="as-src"><input id="as-src" type="url" value={v.source_url} onChange={e => set('source_url', e.target.value)} disabled={!can('articles.change_mediaasset')} /></Field></div>
        </div>
      </div>
      {confirm && <ConfirmDialog title="Excluir imagem" tone="danger" confirmLabel="Excluir definitivamente" busy={state.busy} onConfirm={remove} onCancel={() => setConfirm(false)}>Excluir esta imagem e todas as suas versões do armazenamento? Esta ação não pode ser desfeita.</ConfirmDialog>}
    </Modal>
  )
}
