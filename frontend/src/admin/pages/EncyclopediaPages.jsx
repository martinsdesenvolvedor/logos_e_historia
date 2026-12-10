import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ExternalLink, Eye, EyeOff, FilterX, Globe, ImageIcon, Pencil, Plus, Search, Star, Trash2, X } from 'lucide-react'
import { api, AdminError, qs } from '../adminApi'
import { TimelineList } from '../../pages/TimelinePage'
import { LookupSearch } from '../RelationsEditor'
import { ENTRY_KINDS, lookupState, markerOptions } from '../timelineEntries'
import { useAdmin } from '../AdminSession'
import { EVENT_KINDS } from '../eventKinds'
import { MediaPicker } from '../MediaPicker'
import { DuplicateNotice, ReferenceFields, blankReference, fromReference, useReferenceSave } from '../ReferenceFields'
import { Badge, Card, ConfirmDialog, Empty, Field, ListState, Modal, PageHeader, PAGE_SIZES, Pagination, STATUS_LABELS, fmtDate, fmtNumber, statusTone, useAdminList, useDebounced, useToast, useUrlFilters } from '../ui'

const fieldErrors = error => (error instanceof AdminError ? Object.fromEntries(Object.entries(error.data || {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.join(' ')])) : {})
const eventRange = dates => [...new Set([dates?.start?.label, dates?.end?.label].filter(Boolean))].join(' – ')
const lifespan = dates => [dates?.birth?.label, dates?.death?.label].filter(Boolean).join(' – ')

// ---------------------------------------------------------------- Personagens (listagem)
const DEFAULTS = { search: '', status: '', period: '', area: '', featured: '', ordering: '-updated_at' }
const ALLOWED = { status: ['published', 'draft', 'review'], featured: ['1'], ordering: ['-updated_at', '-published_at', 'name'] }

export function PeopleAdminPage() {
  const { can } = useAdmin()
  const toast = useToast()
  const [filters, setFilter, { clear }] = useUrlFilters(DEFAULTS, ALLOWED)
  const debounced = useDebounced(filters.search)
  const params = useMemo(() => ({ ...filters, search: debounced }), [filters, debounced])
  const list = useAdminList('/people/', params, { sizes: PAGE_SIZES })
  const [periods, setPeriods] = useState([])
  const [areas, setAreas] = useState([])
  const [action, setAction] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.get('/periods/?page_size=200').then(d => setPeriods(d.results ?? d)).catch(() => {})
    api.get('/areas/?page_size=200').then(d => setAreas(d.results ?? d)).catch(() => {})
  }, [])
  const hasFilters = Boolean(filters.search || filters.status || filters.period || filters.area || filters.featured || filters.ordering !== DEFAULTS.ordering)
  const run = async () => {
    const { type, person } = action
    setBusy(true)
    try {
      if (type === 'delete') { await api.del(`/people/${person.id}/`); toast('Personagem excluído.') }
      if (type === 'publish') { await api.post(`/people/${person.id}/publish/`); toast('Personagem publicado.') }
      if (type === 'unpublish') { await api.post(`/people/${person.id}/unpublish/`); toast('Personagem despublicado. Voltou para rascunho.') }
      list.reload()
    } catch (error) { toast(error.message, 'error') } finally { setAction(null); setBusy(false) }
  }
  const texts = {
    delete: { title: 'Excluir personagem', label: 'Excluir definitivamente', tone: 'danger', body: p => <>Excluir <b>{p.name}</b>? As relações deste perfil também serão removidas. Esta ação não pode ser desfeita.</> },
    publish: { title: 'Publicar personagem', label: 'Publicar', tone: 'primary', body: p => <>Publicar <b>{p.name}</b>? Ele ficará visível para todos os leitores.</> },
    unpublish: { title: 'Despublicar personagem', label: 'Despublicar', tone: 'danger', body: p => <>Despublicar <b>{p.name}</b>? Ele deixará de aparecer no site e voltará para rascunho.</> },
  }
  return (
    <>
      <PageHeader title="Personagens históricos" subtitle="Perfis enciclopédicos com datas, fontes e relações." actions={can('articles.add_person') && <Link className="adm-btn adm-btn-primary" to="/painel-admin/personagens/novo"><Plus size={16} aria-hidden="true" /> Novo personagem</Link>} />
      <Card>
        <div className="adm-filters">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="pp-search">Pesquisar personagens</label><input id="pp-search" className={filters.search ? 'has-clear' : ''} placeholder="Pesquisar por nome (com ou sem acentos)" value={filters.search} onChange={e => setFilter('search', e.target.value)} />{filters.search && <button type="button" className="adm-clear" aria-label="Limpar pesquisa" onClick={() => setFilter('search', '')}><X size={15} /></button>}</div>
          <select aria-label="Situação" value={filters.status} onChange={e => setFilter('status', e.target.value)}><option value="">Todas as situações</option><option value="published">Publicados</option><option value="draft">Rascunhos</option></select>
          {periods.length > 0 && <select aria-label="Período" value={filters.period} onChange={e => setFilter('period', e.target.value)}><option value="">Todos os períodos</option>{periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          {areas.length > 0 && <select aria-label="Área" value={filters.area} onChange={e => setFilter('area', e.target.value)}><option value="">Todas as áreas</option>{areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
          <select aria-label="Destaque" value={filters.featured} onChange={e => setFilter('featured', e.target.value)}><option value="">Com e sem destaque</option><option value="1">Somente em destaque</option></select>
          <select aria-label="Ordenação" value={filters.ordering} onChange={e => setFilter('ordering', e.target.value)}><option value="-updated_at">Alterados recentemente</option><option value="-published_at">Publicação mais recente</option><option value="name">Nome (A–Z)</option></select>
          {hasFilters && <button type="button" className="adm-btn adm-btn-ghost adm-clear-filters" onClick={clear}><FilterX size={16} aria-hidden="true" /> Limpar filtros</button>}
        </div>
        <ListState list={list} empty={<Empty title="Nenhum personagem encontrado">{hasFilters ? 'Ajuste os filtros para ampliar a busca.' : 'Cadastre o primeiro personagem histórico.'}</Empty>}>
          <div className="adm-table-wrap">
            <table className={`adm-table ${list.status === 'refreshing' ? 'is-refreshing' : ''}`}>
              <thead><tr><th>Personagem</th><th>Período</th><th>Situação</th><th>Publicação</th><th className="adm-th-actions">Ações</th></tr></thead>
              <tbody>{list.rows.map(p => (
                <tr key={p.id}>
                  <td data-label="Personagem"><span className="adm-iconcell">{p.cover?.url ? <img className="adm-thumb-portrait" src={p.cover.url} alt="" /> : <span className="adm-refs-noimg"><ImageIcon size={15} aria-hidden="true" /></span>}<span><b>{p.name}{p.featured ? ' ★' : ''}</b><small>{lifespan(p.dates) || 'Datas não informadas'}</small></span></span></td>
                  <td data-label="Período">{p.period_detail?.name || '—'}</td>
                  <td data-label="Situação"><Badge tone={statusTone(p.status)}>{STATUS_LABELS[p.status]}</Badge></td>
                  <td data-label="Publicação">{fmtDate(p.published_at)}</td>
                  <td className="adm-actions-cell"><div className="adm-actions">
                    {can('articles.change_person') ? <Link className="adm-act adm-act-edit" to={`/painel-admin/personagens/${p.id}/editar`} title="Editar" aria-label={`Editar ${p.name}`}><Pencil size={16} /></Link> : <span className="adm-act-slot" />}
                    {p.public_url ? <a className="adm-act adm-act-view" href={p.public_url} target="_blank" rel="noopener noreferrer" title="Ver no site" aria-label={`Ver ${p.name} no site`}><ExternalLink size={16} /></a> : <span className="adm-act-slot" />}
                    {can('articles.publish_person') ? (p.status === 'published'
                      ? <button className="adm-act adm-act-unpublish" title="Despublicar" aria-label={`Despublicar ${p.name}`} onClick={() => setAction({ type: 'unpublish', person: p })}><EyeOff size={16} /></button>
                      : <button className="adm-act adm-act-publish" title="Publicar" aria-label={`Publicar ${p.name}`} onClick={() => setAction({ type: 'publish', person: p })}><Globe size={16} /></button>) : <span className="adm-act-slot" />}
                    {can('articles.delete_person') ? <button className="adm-act adm-act-delete" title="Excluir" aria-label={`Excluir ${p.name}`} onClick={() => setAction({ type: 'delete', person: p })}><Trash2 size={16} /></button> : <span className="adm-act-slot" />}
                  </div></td>
                </tr>))}</tbody>
            </table>
          </div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {action && <ConfirmDialog title={texts[action.type].title} confirmLabel={texts[action.type].label} tone={texts[action.type].tone} busy={busy} onConfirm={run} onCancel={() => setAction(null)}>{texts[action.type].body(action.person)}</ConfirmDialog>}
    </>
  )
}

// ---------------------------------------------------------------- cadastros auxiliares (somente administrador)
function useCrud(path, reload, label) {
  const toast = useToast()
  const [editing, setEditing] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [state, setState] = useState({ busy: false, errors: {}, message: '' })
  const save = async values => {
    setState({ busy: true, errors: {}, message: '' })
    try {
      if (editing.id) await api.patch(`${path}${editing.id}/`, values); else await api.post(path, values)
      toast(`${label} ${editing.id ? 'atualizado(a)' : 'cadastrado(a)'}.`); setEditing(null); reload()
      setState({ busy: false, errors: {}, message: '' })
    } catch (error) { setState({ busy: false, errors: fieldErrors(error), message: error.message }) }
  }
  const remove = async () => {
    setState(s => ({ ...s, busy: true }))
    try { await api.del(`${path}${removing.id}/`); toast(`${label} excluído(a).`); reload() } catch (error) { toast(error.message, 'error') }
    setRemoving(null); setState({ busy: false, errors: {}, message: '' })
  }
  return { editing, setEditing, removing, setRemoving, state, save, remove, close: () => { setEditing(null); setState({ busy: false, errors: {}, message: '' }) } }
}

const ModalFooter = ({ onClose, busy, disabled, onSave }) => <><button className="adm-btn adm-btn-ghost" onClick={onClose}>Cancelar</button><button className="adm-btn adm-btn-primary" disabled={busy || disabled} onClick={onSave}>{busy ? 'Salvando…' : 'Salvar'}</button></>
const yearText = y => (y === null || y === undefined || y === '' ? '' : y < 0 ? `${-y} a.C.` : String(y))
const toYear = v => (v === '' || v === null || v === undefined ? null : Number(v))

export function PeriodsAreasPage() {
  const { can } = useAdmin()
  const periods = useAdminList('/periods/', {}, { sizes: PAGE_SIZES, url: false })
  const areas = useAdminList('/areas/', {}, { sizes: PAGE_SIZES, url: false })
  const pCrud = useCrud('/periods/', periods.reload, 'Período')
  const aCrud = useCrud('/areas/', areas.reload, 'Área')
  return (
    <>
      <PageHeader title="Períodos e áreas" subtitle="Classificações compartilhadas pelos módulos da Enciclopédia." />
      <div className="adm-grid-2">
        <Card title="Períodos históricos" actions={can('articles.add_historicalperiod') && <button className="adm-btn adm-btn-primary" onClick={() => pCrud.setEditing({})}><Plus size={16} aria-hidden="true" /> Novo período</button>}>
          <ListState list={periods} empty={<Empty title="Nenhum período cadastrado" />}>
            <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Período</th><th>Intervalo</th><th>Personagens</th><th><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>{periods.rows.map(p => <tr key={p.id}>
                <td data-label="Período"><span className="adm-iconcell">{p.image?.url ? <img className="adm-thumb-portrait" src={p.image.url} alt="" /> : <span className="adm-refs-noimg"><ImageIcon size={15} aria-hidden="true" /></span>}<span><b>{p.name}</b><small>{p.eyebrow || '—'}</small></span></span></td>
                <td data-label="Intervalo">{[yearText(p.start_year), yearText(p.end_year)].filter(Boolean).join(' – ') || '—'}</td>
                <td data-label="Personagens">{fmtNumber(p.people_count)}</td>
                <td className="adm-row-actions">
                  {can('articles.change_historicalperiod') && <button className="adm-icon-btn" aria-label={`Editar ${p.name}`} title="Editar" onClick={() => pCrud.setEditing(p)}><Pencil size={16} /></button>}
                  {can('articles.delete_historicalperiod') && <button className="adm-icon-btn adm-danger" aria-label={`Excluir ${p.name}`} title="Excluir" onClick={() => pCrud.setRemoving(p)}><Trash2 size={16} /></button>}
                </td></tr>)}</tbody></table></div>
            <Pagination list={periods} />
          </ListState>
        </Card>
        <Card title="Áreas de atuação" actions={can('articles.add_knowledgearea') && <button className="adm-btn adm-btn-primary" onClick={() => aCrud.setEditing({})}><Plus size={16} aria-hidden="true" /> Nova área</button>}>
          <ListState list={areas} empty={<Empty title="Nenhuma área cadastrada" />}>
            <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Área</th><th>Ordem</th><th>Personagens</th><th><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>{areas.rows.map(a => <tr key={a.id}>
                <td data-label="Área"><b>{a.name}</b></td><td data-label="Ordem">{a.order}</td><td data-label="Personagens">{fmtNumber(a.people_count)}</td>
                <td className="adm-row-actions">
                  {can('articles.change_knowledgearea') && <button className="adm-icon-btn" aria-label={`Editar ${a.name}`} title="Editar" onClick={() => aCrud.setEditing(a)}><Pencil size={16} /></button>}
                  {can('articles.delete_knowledgearea') && <button className="adm-icon-btn adm-danger" aria-label={`Excluir ${a.name}`} title="Excluir" onClick={() => aCrud.setRemoving(a)}><Trash2 size={16} /></button>}
                </td></tr>)}</tbody></table></div>
            <Pagination list={areas} />
          </ListState>
        </Card>
      </div>
      {pCrud.editing && <PeriodForm initial={pCrud.editing} state={pCrud.state} onSave={pCrud.save} onClose={pCrud.close} />}
      {aCrud.editing && <AreaForm initial={aCrud.editing} state={aCrud.state} onSave={aCrud.save} onClose={aCrud.close} />}
      {pCrud.removing && <ConfirmDialog title="Excluir período" tone="danger" confirmLabel="Excluir" busy={pCrud.state.busy} onConfirm={pCrud.remove} onCancel={() => pCrud.setRemoving(null)}>Excluir <b>{pCrud.removing.name}</b>? {pCrud.removing.people_count > 0 ? 'Há personagens neste período: a exclusão será recusada.' : 'Esta ação não pode ser desfeita.'}</ConfirmDialog>}
      {aCrud.removing && <ConfirmDialog title="Excluir área" tone="danger" confirmLabel="Excluir" busy={aCrud.state.busy} onConfirm={aCrud.remove} onCancel={() => aCrud.setRemoving(null)}>Excluir <b>{aCrud.removing.name}</b>? {aCrud.removing.people_count > 0 ? `A área será retirada de ${aCrud.removing.people_count} personagem(ns). ` : ''}Esta ação não pode ser desfeita.</ConfirmDialog>}
    </>
  )
}

function PeriodForm({ initial, state, onSave, onClose }) {
  const [v, setV] = useState({ name: initial.name || '', slug: initial.slug || '', eyebrow: initial.eyebrow || '', description: initial.description || '', start_year: initial.start_year ?? '', end_year: initial.end_year ?? '', cover_asset: initial.cover_asset ?? null, order: initial.order ?? 0 })
  const [image, setImage] = useState(initial.image?.url || '')
  const [picking, setPicking] = useState(false)
  const set = (k, value) => setV(c => ({ ...c, [k]: value }))
  return (
    <Modal title={initial.id ? 'Editar período' : 'Novo período'} onClose={onClose} footer={<ModalFooter onClose={onClose} busy={state.busy} disabled={!v.name.trim()} onSave={() => onSave({ ...v, start_year: toYear(v.start_year), end_year: toYear(v.end_year), order: Number(v.order) || 0 })} />}>
      {state.message && !Object.keys(state.errors).length && <p className="adm-form-error" role="alert">{state.message}</p>}
      <Field label="Nome" htmlFor="pd-name" error={state.errors.name}><input id="pd-name" value={v.name} onChange={e => set('name', e.target.value)} maxLength={120} /></Field>
      <Field label="Sobretítulo" htmlFor="pd-eye" hint="Rótulo curto em maiúsculas nos cartões (ex.: IDADE MÉDIA)." error={state.errors.eyebrow}><input id="pd-eye" value={v.eyebrow} onChange={e => set('eyebrow', e.target.value)} maxLength={60} /></Field>
      <Field label="Endereço na URL" htmlFor="pd-slug" hint="Deixe em branco para gerar a partir do nome." error={state.errors.slug}><input id="pd-slug" value={v.slug} onChange={e => set('slug', e.target.value)} maxLength={140} /></Field>
      <div className="adm-three">
        <Field label="Ano inicial" htmlFor="pd-start" hint="Negativo = a.C." error={state.errors.start_year}><input id="pd-start" type="number" value={v.start_year} onChange={e => set('start_year', e.target.value)} /></Field>
        <Field label="Ano final" htmlFor="pd-end" error={state.errors.end_year}><input id="pd-end" type="number" value={v.end_year} onChange={e => set('end_year', e.target.value)} /></Field>
        <Field label="Ordem" htmlFor="pd-order"><input id="pd-order" type="number" value={v.order} onChange={e => set('order', e.target.value)} /></Field>
      </div>
      <Field label="Descrição" htmlFor="pd-desc" error={state.errors.description}><textarea id="pd-desc" rows={3} value={v.description} onChange={e => set('description', e.target.value)} /></Field>
      <div className="adm-cover-row">
        {v.cover_asset && image ? <img src={image} alt="" /> : <span className="adm-cover-empty"><ImageIcon size={22} aria-hidden="true" />Sem imagem</span>}
        <div><button type="button" className="adm-btn adm-btn-ghost" onClick={() => setPicking(true)}>{v.cover_asset ? 'Trocar imagem' : 'Escolher imagem'}</button>{v.cover_asset && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => { set('cover_asset', null); setImage('') }}>Remover</button>}</div>
      </div>
      {picking && <MediaPicker onClose={() => setPicking(false)} onSelect={asset => { set('cover_asset', asset.id); setImage(asset.url); setPicking(false) }} />}
    </Modal>
  )
}

function AreaForm({ initial, state, onSave, onClose, title }) {
  const [v, setV] = useState({ name: initial.name || '', slug: initial.slug || '', order: initial.order ?? 0 })
  const set = (k, value) => setV(c => ({ ...c, [k]: value }))
  return (
    <Modal title={title || (initial.id ? 'Editar área' : 'Nova área de atuação')} onClose={onClose} footer={<ModalFooter onClose={onClose} busy={state.busy} disabled={!v.name.trim()} onSave={() => onSave({ ...v, order: Number(v.order) || 0 })} />}>
      {state.message && !Object.keys(state.errors).length && <p className="adm-form-error" role="alert">{state.message}</p>}
      <Field label="Nome" htmlFor="ar-name" error={state.errors.name}><input id="ar-name" value={v.name} onChange={e => set('name', e.target.value)} maxLength={120} /></Field>
      <Field label="Endereço na URL" htmlFor="ar-slug" hint="Deixe em branco para gerar a partir do nome." error={state.errors.slug}><input id="ar-slug" value={v.slug} onChange={e => set('slug', e.target.value)} maxLength={140} /></Field>
      <Field label="Ordem" htmlFor="ar-order"><input id="ar-order" type="number" value={v.order} onChange={e => set('order', e.target.value)} /></Field>
    </Modal>
  )
}

// ---------------------------------------------------------------- referências acadêmicas
const KINDS = [['book', 'Livro'], ['chapter', 'Capítulo de livro'], ['article', 'Artigo acadêmico'], ['primary', 'Fonte primária'], ['document', 'Documento'], ['web', 'Página eletrônica'], ['other', 'Outro']]

export function ReferencesPage() {
  const { can } = useAdmin()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [filters, setFilter] = useUrlFilters({ search: '' }, {})
  const debounced = useDebounced(filters.search)
  const list = useAdminList('/references/', useMemo(() => ({ search: debounced }), [debounced]), { sizes: PAGE_SIZES })
  const crud = useCrud('/references/', list.reload, 'Fonte')
  useEffect(() => { if (params.get('novo') && can('articles.add_academicreference')) { crud.setEditing({}); setParams({}, { replace: true }) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHeader title="Referências acadêmicas" subtitle="Fontes cadastradas uma única vez e reutilizadas nos perfis (página e nota ficam em cada associação)." actions={can('articles.add_academicreference') && <button className="adm-btn adm-btn-primary" onClick={() => crud.setEditing({})}><Plus size={16} aria-hidden="true" /> Nova fonte</button>} />
      <Card>
        <div className="adm-filters"><div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="rf-search">Pesquisar fontes</label><input id="rf-search" placeholder="Pesquisar por autor ou título" value={filters.search} onChange={e => setFilter('search', e.target.value)} /></div></div>
        <ListState list={list} empty={<Empty title="Nenhuma fonte cadastrada">{filters.search ? 'Nada encontrado para a pesquisa.' : 'Cadastre a primeira referência acadêmica.'}</Empty>}>
          <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Referência</th><th>Tipo</th><th>Usos</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{list.rows.map(r => <tr key={r.id}>
              <td data-label="Referência"><span className="adm-ref-citation">{r.citation}</span></td>
              <td data-label="Tipo">{(KINDS.find(k => k[0] === r.kind) || [, r.kind])[1]}{r.is_primary_source ? ' · primária' : ''}</td>
              <td data-label="Usos">{fmtNumber(r.usage)}</td>
              <td className="adm-row-actions">
                {can('articles.change_academicreference') && <button className="adm-icon-btn" aria-label={`Editar ${r.title}`} title="Editar" onClick={() => crud.setEditing(r)}><Pencil size={16} /></button>}
                {can('articles.delete_academicreference') && <button className="adm-icon-btn adm-danger" aria-label={`Excluir ${r.title}`} title="Excluir" onClick={() => crud.setRemoving(r)}><Trash2 size={16} /></button>}
              </td></tr>)}</tbody></table></div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {crud.editing && <ReferenceForm initial={crud.editing} onSaved={(saved, how) => { toast(how === 'saved' ? `Fonte ${crud.editing.id ? 'atualizada' : 'cadastrada'}.` : 'Esta fonte já estava cadastrada: nenhum registro novo foi criado.'); crud.close(); list.reload() }} onClose={crud.close} />}
      {crud.removing && <ConfirmDialog title="Excluir fonte" tone="danger" confirmLabel="Excluir" busy={crud.state.busy} onConfirm={crud.remove} onCancel={() => crud.setRemoving(null)}>Excluir <b>{crud.removing.title}</b>? {crud.removing.usage > 0 ? `Ela é usada em ${crud.removing.usage} perfil(is): a exclusão será recusada.` : 'Esta ação não pode ser desfeita.'}</ConfirmDialog>}
    </>
  )
}

function ReferenceForm({ initial, onSaved, onClose }) {
  const [v, setV] = useState(() => (initial.id ? fromReference(initial) : blankReference()))
  const { state, save, reset } = useReferenceSave()
  const set = (k, value) => setV(c => ({ ...c, [k]: value }))
  const submit = async confirmDistinct => { const saved = await save(initial.id, v, { confirmDistinct }); if (saved) onSaved(saved, 'saved') }
  const useExisting = () => { reset(); onSaved(null, 'existing') }
  const footer = <><button className="adm-btn adm-btn-ghost" onClick={onClose}>Cancelar</button><button className="adm-btn adm-btn-primary" disabled={state.busy || !v.title.trim()} onClick={() => submit(false)}>{state.busy ? 'Salvando…' : 'Salvar'}</button></>
  return (
    <Modal size="lg" title={initial.id ? 'Editar fonte' : 'Nova referência acadêmica'} onClose={onClose} footer={footer}>
      {state.message && !state.existing.length && !state.similar.length && <p className="adm-form-error" role="alert">{state.message}</p>}
      <ReferenceFields values={v} set={set} errors={state.errors} idPrefix="rf" />
      <div className="adm-ref-form-extra">
        <label className="adm-check"><input type="checkbox" checked={v.is_primary_source} onChange={e => set('is_primary_source', e.target.checked)} /> Fonte primária</label>
        <Field label="Observações internas" htmlFor="rf-notes" hint="Não aparecem para o leitor."><textarea id="rf-notes" rows={2} value={v.notes} onChange={e => set('notes', e.target.value)} /></Field>
      </div>
      <DuplicateNotice state={state} busy={state.busy} onUse={useExisting} onConfirmDistinct={() => submit(true)} />
    </Modal>
  )
}

// ---------------------------------------------------------------- Eventos históricos (listagem)
const EV_DEFAULTS = { search: '', status: '', period: '', area: '', kind: '', featured: '', ordering: '-updated_at' }
const EV_ALLOWED = { status: ['published', 'draft', 'review'], kind: ['context', 'council', 'religious', 'political', 'conflict', 'cultural', 'other'], featured: ['1'], ordering: ['-updated_at', '-published_at', 'title', 'start_sort'] }

export function EventsAdminPage() {
  const { can } = useAdmin()
  const toast = useToast()
  const [filters, setFilter, { clear }] = useUrlFilters(EV_DEFAULTS, EV_ALLOWED)
  const debounced = useDebounced(filters.search)
  const params = useMemo(() => ({ ...filters, search: debounced }), [filters, debounced])
  const list = useAdminList('/events/', params, { sizes: PAGE_SIZES })
  const [periods, setPeriods] = useState([])
  const [areas, setAreas] = useState([])
  const [action, setAction] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.get('/periods/?page_size=200').then(d => setPeriods(d.results ?? d)).catch(() => {})
    api.get('/areas/?page_size=200').then(d => setAreas(d.results ?? d)).catch(() => {})
  }, [])
  const hasFilters = Boolean(filters.search || filters.status || filters.period || filters.area || filters.featured || filters.kind || filters.ordering !== EV_DEFAULTS.ordering)
  const run = async () => {
    const { type, item: person } = action
    setBusy(true)
    try {
      if (type === 'delete') { await api.del(`/events/${person.id}/`); toast('Evento excluído.') }
      if (type === 'publish') { await api.post(`/events/${person.id}/publish/`); toast('Evento publicado.') }
      if (type === 'unpublish') { await api.post(`/events/${person.id}/unpublish/`); toast('Evento despublicado. Voltou para rascunho.') }
      list.reload()
    } catch (error) { toast(error.message, 'error') } finally { setAction(null); setBusy(false) }
  }
  const texts = {
    delete: { title: 'Excluir evento', label: 'Excluir definitivamente', tone: 'danger', body: p => <>Excluir <b>{p.title}</b>? As relações deste evento também serão removidas. Esta ação não pode ser desfeita.</> },
    publish: { title: 'Publicar evento', label: 'Publicar', tone: 'primary', body: p => <>Publicar <b>{p.title}</b>? Ele ficará visível para todos os leitores.</> },
    unpublish: { title: 'Despublicar evento', label: 'Despublicar', tone: 'danger', body: p => <>Despublicar <b>{p.title}</b>? Ele deixará de aparecer no site e voltará para rascunho.</> },
  }
  return (
    <>
      <PageHeader title="Eventos históricos" subtitle="Acontecimentos com datas, causas, consequências, fontes e relações." actions={can('articles.add_event') && <Link className="adm-btn adm-btn-primary" to="/painel-admin/eventos/novo"><Plus size={16} aria-hidden="true" /> Novo evento</Link>} />
      <Card>
        <div className="adm-filters">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="ev-search">Pesquisar eventos</label><input id="ev-search" className={filters.search ? 'has-clear' : ''} placeholder="Pesquisar por título ou local (com ou sem acentos)" value={filters.search} onChange={e => setFilter('search', e.target.value)} />{filters.search && <button type="button" className="adm-clear" aria-label="Limpar pesquisa" onClick={() => setFilter('search', '')}><X size={15} /></button>}</div>
          <select aria-label="Situação" value={filters.status} onChange={e => setFilter('status', e.target.value)}><option value="">Todas as situações</option><option value="published">Publicados</option><option value="draft">Rascunhos</option></select>
          {periods.length > 0 && <select aria-label="Período" value={filters.period} onChange={e => setFilter('period', e.target.value)}><option value="">Todos os períodos</option>{periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          <select aria-label="Tipo" value={filters.kind} onChange={e => setFilter('kind', e.target.value)}><option value="">Todos os tipos</option>{EVENT_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
          {areas.length > 0 && <select aria-label="Área" value={filters.area} onChange={e => setFilter('area', e.target.value)}><option value="">Todas as áreas</option>{areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
          <select aria-label="Destaque" value={filters.featured} onChange={e => setFilter('featured', e.target.value)}><option value="">Com e sem destaque</option><option value="1">Somente em destaque</option></select>
          <select aria-label="Ordenação" value={filters.ordering} onChange={e => setFilter('ordering', e.target.value)}><option value="-updated_at">Alterados recentemente</option><option value="-published_at">Publicação mais recente</option><option value="title">Título (A–Z)</option><option value="start_sort">Cronologia histórica</option></select>
          {hasFilters && <button type="button" className="adm-btn adm-btn-ghost adm-clear-filters" onClick={clear}><FilterX size={16} aria-hidden="true" /> Limpar filtros</button>}
        </div>
        <ListState list={list} empty={<Empty title="Nenhum evento encontrado">{hasFilters ? 'Ajuste os filtros para ampliar a busca.' : 'Cadastre o primeiro evento histórico.'}</Empty>}>
          <div className="adm-table-wrap">
            <table className={`adm-table ${list.status === 'refreshing' ? 'is-refreshing' : ''}`}>
              <thead><tr><th>Evento</th><th>Tipo e período</th><th>Situação</th><th>Publicação</th><th className="adm-th-actions">Ações</th></tr></thead>
              <tbody>{list.rows.map(p => (
                <tr key={p.id}>
                  <td data-label="Evento"><span className="adm-iconcell">{p.cover?.url ? <img className="adm-thumb-event" src={p.cover.url} alt="" /> : <span className="adm-refs-noimg"><ImageIcon size={15} aria-hidden="true" /></span>}<span><b>{p.title}{p.featured ? ' ★' : ''}</b><small>{eventRange(p.dates) || 'Datas não informadas'}</small></span></span></td>
                  <td data-label="Tipo e período">{p.kind_label}<small className="adm-cell-sub">{p.period_detail?.name || 'Sem período'}</small></td>
                  <td data-label="Situação"><Badge tone={statusTone(p.status)}>{STATUS_LABELS[p.status]}</Badge></td>
                  <td data-label="Publicação">{fmtDate(p.published_at)}</td>
                  <td className="adm-actions-cell"><div className="adm-actions">
                    {can('articles.change_event') ? <Link className="adm-act adm-act-edit" to={`/painel-admin/eventos/${p.id}/editar`} title="Editar" aria-label={`Editar ${p.title}`}><Pencil size={16} /></Link> : <span className="adm-act-slot" />}
                    {p.public_url ? <a className="adm-act adm-act-view" href={p.public_url} target="_blank" rel="noopener noreferrer" title="Ver no site" aria-label={`Ver ${p.title} no site`}><ExternalLink size={16} /></a> : <span className="adm-act-slot" />}
                    {can('articles.publish_event') ? (p.status === 'published'
                      ? <button className="adm-act adm-act-unpublish" title="Despublicar" aria-label={`Despublicar ${p.title}`} onClick={() => setAction({ type: 'unpublish', item: p })}><EyeOff size={16} /></button>
                      : <button className="adm-act adm-act-publish" title="Publicar" aria-label={`Publicar ${p.title}`} onClick={() => setAction({ type: 'publish', item: p })}><Globe size={16} /></button>) : <span className="adm-act-slot" />}
                    {can('articles.delete_event') ? <button className="adm-act adm-act-delete" title="Excluir" aria-label={`Excluir ${p.title}`} onClick={() => setAction({ type: 'delete', item: p })}><Trash2 size={16} /></button> : <span className="adm-act-slot" />}
                  </div></td>
                </tr>))}</tbody>
            </table>
          </div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {action && <ConfirmDialog title={texts[action.type].title} confirmLabel={texts[action.type].label} tone={texts[action.type].tone} busy={busy} onConfirm={run} onCancel={() => setAction(null)}>{texts[action.type].body(action.item)}</ConfirmDialog>}
    </>
  )
}

const GL_DEFAULTS = { search: '', status: '', period: '', area: '', letter: '', featured: '', ordering: '-updated_at' }
const GL_ALLOWED = { status: ['published', 'draft', 'review'], letter: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''), featured: ['1'], ordering: ['-updated_at', '-published_at', 'sort_key'] }

// ---------------------------------------------------------------- Glossário (Etapa D · migration 0015)
export function GlossaryAdminPage() {
  const { can } = useAdmin()
  const toast = useToast()
  const [filters, setFilter, { clear }] = useUrlFilters(GL_DEFAULTS, GL_ALLOWED)
  const debounced = useDebounced(filters.search)
  const params = useMemo(() => ({ ...filters, search: debounced }), [filters, debounced])
  const list = useAdminList('/glossary/', params, { sizes: PAGE_SIZES })
  const [periods, setPeriods] = useState([])
  const [areas, setAreas] = useState([])
  const [action, setAction] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.get('/periods/?page_size=200').then(d => setPeriods(d.results ?? d)).catch(() => {})
    api.get('/areas/?page_size=200').then(d => setAreas(d.results ?? d)).catch(() => {})
  }, [])
  const hasFilters = Boolean(filters.search || filters.status || filters.period || filters.area || filters.featured || filters.letter || filters.ordering !== GL_DEFAULTS.ordering)
  const run = async () => {
    const { type, item: person } = action
    setBusy(true)
    try {
      if (type === 'delete') { await api.del(`/glossary/${person.id}/`); toast('Termo excluído.') }
      if (type === 'publish') { await api.post(`/glossary/${person.id}/publish/`); toast('Termo publicado.') }
      if (type === 'unpublish') { await api.post(`/glossary/${person.id}/unpublish/`); toast('Termo despublicado. Voltou para rascunho.') }
      list.reload()
    } catch (error) { toast(error.message, 'error') } finally { setAction(null); setBusy(false) }
  }
  const texts = {
    delete: { title: 'Excluir termo', label: 'Excluir definitivamente', tone: 'danger', body: p => <>Excluir <b>{p.term}</b>? As associações deste termo também serão removidas (os registros associados permanecem). Esta ação não pode ser desfeita.</> },
    publish: { title: 'Publicar termo', label: 'Publicar', tone: 'primary', body: p => <>Publicar <b>{p.term}</b>? Ele ficará visível para todos os leitores.</> },
    unpublish: { title: 'Despublicar termo', label: 'Despublicar', tone: 'danger', body: p => <>Despublicar <b>{p.term}</b>? Ele deixará de aparecer no site e voltará para rascunho.</> },
  }
  return (
    <>
      <PageHeader title="Glossário" subtitle="Conceitos teológicos, bíblicos, filosóficos e históricos, com definição, fontes e relações." actions={can('articles.add_glossaryterm') && <Link className="adm-btn adm-btn-primary" to="/painel-admin/glossario/novo"><Plus size={16} aria-hidden="true" /> Novo termo</Link>} />
      <Card>
        <div className="adm-filters">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="gl-search">Pesquisar termos</label><input id="gl-search" className={filters.search ? 'has-clear' : ''} placeholder="Pesquisar termo, sinônimo ou definição (com ou sem acentos)" value={filters.search} onChange={e => setFilter('search', e.target.value)} />{filters.search && <button type="button" className="adm-clear" aria-label="Limpar pesquisa" onClick={() => setFilter('search', '')}><X size={15} /></button>}</div>
          <select aria-label="Situação" value={filters.status} onChange={e => setFilter('status', e.target.value)}><option value="">Todas as situações</option><option value="published">Publicados</option><option value="draft">Rascunhos</option></select>
          {periods.length > 0 && <select aria-label="Período" value={filters.period} onChange={e => setFilter('period', e.target.value)}><option value="">Todos os períodos</option>{periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          <select aria-label="Letra" value={filters.letter} onChange={e => setFilter('letter', e.target.value)}><option value="">Todas as letras</option>{GL_ALLOWED.letter.map(l => <option key={l} value={l}>{l}</option>)}</select>
          {areas.length > 0 && <select aria-label="Área" value={filters.area} onChange={e => setFilter('area', e.target.value)}><option value="">Todas as áreas</option>{areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
          <select aria-label="Destaque" value={filters.featured} onChange={e => setFilter('featured', e.target.value)}><option value="">Com e sem destaque</option><option value="1">Somente em destaque</option></select>
          <select aria-label="Ordenação" value={filters.ordering} onChange={e => setFilter('ordering', e.target.value)}><option value="-updated_at">Alterados recentemente</option><option value="-published_at">Publicação mais recente</option><option value="sort_key">Termo (A–Z)</option></select>
          {hasFilters && <button type="button" className="adm-btn adm-btn-ghost adm-clear-filters" onClick={clear}><FilterX size={16} aria-hidden="true" /> Limpar filtros</button>}
        </div>
        <ListState list={list} empty={<Empty title="Nenhum termo encontrado">{hasFilters ? 'Ajuste os filtros para ampliar a busca.' : 'Cadastre o primeiro termo do glossário.'}</Empty>}>
          <div className="adm-table-wrap">
            <table className={`adm-table ${list.status === 'refreshing' ? 'is-refreshing' : ''}`}>
              <thead><tr><th>Termo</th><th>Área e período</th><th>Situação</th><th>Publicação</th><th className="adm-th-actions">Ações</th></tr></thead>
              <tbody>{list.rows.map(p => (
                <tr key={p.id}>
                  <td data-label="Termo"><span className="adm-iconcell">{p.cover?.url ? <img className="adm-thumb-event" src={p.cover.url} alt="" /> : <span className="adm-refs-noimg"><ImageIcon size={15} aria-hidden="true" /></span>}<span><b>{p.term}{p.featured ? ' ★' : ''}</b><small>{p.summary || 'Sem definição breve'}</small></span></span></td>
                  <td data-label="Área e período">{p.area_names?.join(' · ') || 'Sem área'}<small className="adm-cell-sub">{p.period_detail?.name || 'Sem período'}</small></td>
                  <td data-label="Situação"><Badge tone={statusTone(p.status)}>{STATUS_LABELS[p.status]}</Badge></td>
                  <td data-label="Publicação">{fmtDate(p.published_at)}</td>
                  <td className="adm-actions-cell"><div className="adm-actions">
                    {can('articles.change_glossaryterm') ? <Link className="adm-act adm-act-edit" to={`/painel-admin/glossario/${p.id}/editar`} title="Editar" aria-label={`Editar ${p.term}`}><Pencil size={16} /></Link> : <span className="adm-act-slot" />}
                    {p.public_url ? <a className="adm-act adm-act-view" href={p.public_url} target="_blank" rel="noopener noreferrer" title="Ver no site" aria-label={`Ver ${p.term} no site`}><ExternalLink size={16} /></a> : <span className="adm-act-slot" />}
                    {can('articles.publish_glossaryterm') ? (p.status === 'published'
                      ? <button className="adm-act adm-act-unpublish" title="Despublicar" aria-label={`Despublicar ${p.term}`} onClick={() => setAction({ type: 'unpublish', item: p })}><EyeOff size={16} /></button>
                      : <button className="adm-act adm-act-publish" title="Publicar" aria-label={`Publicar ${p.term}`} onClick={() => setAction({ type: 'publish', item: p })}><Globe size={16} /></button>) : <span className="adm-act-slot" />}
                    {can('articles.delete_glossaryterm') ? <button className="adm-act adm-act-delete" title="Excluir" aria-label={`Excluir ${p.term}`} onClick={() => setAction({ type: 'delete', item: p })}><Trash2 size={16} /></button> : <span className="adm-act-slot" />}
                  </div></td>
                </tr>))}</tbody>
            </table>
          </div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {action && <ConfirmDialog title={texts[action.type].title} confirmLabel={texts[action.type].label} tone={texts[action.type].tone} busy={busy} onConfirm={run} onCancel={() => setAction(null)}>{texts[action.type].body(action.item)}</ConfirmDialog>}
    </>
  )
}


// ---------------------------------------------------------------- Linha do tempo (gerenciamento editorial · migration 0014)
/**
 * Marcos = associações a Eventos e Personagens já cadastrados (sem recadastro e sem copiar datas). Editor prepara
 * rascunhos; Publicador autoriza/retira da apresentação; administrador gerencia destaques e prioridade. Um marco só
 * aparece no site com a apresentação autorizada, o registro original publicado e a data conhecida.
 */
const TL_DEFAULTS = { search: '', status: '', visibility: '', kind: '', period: '', featured: '', ordering: 'tl_key' }
const TL_ALLOWED = { status: ['published', 'draft'], visibility: ['public', 'hidden'], kind: ['event', 'birth', 'death', 'life'], featured: ['1'], ordering: ['tl_key', '-updated_at', '-priority'] }

function TimelineAddDialog({ onClose, onAdded }) {
  const toast = useToast()
  const [type, setType] = useState('event')
  const [picked, setPicked] = useState(null)
  const [kinds, setKinds] = useState([])
  const [busy, setBusy] = useState(false)
  const options = picked ? markerOptions(picked, type) : []
  const pick = item => {
    if (type === 'event') { save(item, ['event']); return }
    setPicked(item)
    setKinds(markerOptions(item, 'person').filter(o => o.selectable && o.value !== 'life').map(o => o.value))
  }
  const save = async (item, list) => {
    setBusy(true)
    let added = 0
    for (const kind of list) {
      try { await api.post('/timeline/', type === 'event' ? { kind, event: item.id } : { kind, person: item.id }); added += 1 } catch (error) { toast(error.message, 'error') }
    }
    setBusy(false)
    if (added) { toast(added === 1 ? 'Marco adicionado como rascunho.' : `${added} marcos adicionados como rascunho.`); onAdded() }
    setPicked(null)
  }
  return (
    <Modal title="Adicionar à linha do tempo" onClose={onClose} size="md" footer={<button className="adm-btn adm-btn-ghost" onClick={onClose}>Fechar</button>}>
      <p className="adm-muted">Selecione um registro já cadastrado. A data e os textos continuam vindo do cadastro original; o marco entra como rascunho, sem aparecer no site.</p>
      <div className="adm-tabs" role="tablist" aria-label="Origem do marco">
        {[['event', 'Eventos históricos'], ['person', 'Personagens']].map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={type === value} className={type === value ? 'is-active' : ''} onClick={() => { setType(value); setPicked(null) }}>{label}</button>)}
      </div>
      {!picked && <LookupSearch key={type} kind={type === 'event' ? 'events' : 'people'} query="&timeline=1" itemState={item => lookupState(item, type)} onPick={pick} onClose={onClose} />}
      {picked && <fieldset className="adm-tl-markers" disabled={busy}>
        <legend><b>{picked.title}</b> · escolha os marcos</legend>
        {options.map(o => <label key={o.value} className={o.selectable ? '' : 'is-disabled'}><input type="checkbox" disabled={!o.selectable} checked={kinds.includes(o.value)} onChange={e => setKinds(k => (e.target.checked ? [...k, o.value] : k.filter(x => x !== o.value)))} /> {o.label}{o.reason && <small> — {o.reason}</small>}</label>)}
        <p className="adm-muted">Nascimento e falecimento são marcos distintos. “Vida” mostra o personagem uma única vez, no intervalo completo.</p>
        <div className="adm-actionbar"><button type="button" className="adm-btn adm-btn-ghost" onClick={() => setPicked(null)}>Voltar</button><button type="button" className="adm-btn adm-btn-primary" disabled={!kinds.length || busy} onClick={() => save(picked, kinds)}>{busy ? 'Aguarde…' : 'Adicionar marcos'}</button></div>
      </fieldset>}
    </Modal>
  )
}

function TimelinePreviewDialog({ onClose }) {
  const [mode, setMode] = useState('')
  const [page, setPage] = useState(1)
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  useEffect(() => {
    let active = true
    setState(s => ({ ...s, status: 'loading' }))
    api.get(`/timeline/preview/${qs({ modo: mode, page: page > 1 ? page : '' })}`).then(data => active && setState({ status: 'ready', data, error: null }), error => active && setState({ status: 'error', data: null, error }))
    return () => { active = false }
  }, [mode, page])
  const count = state.data?.count || 0
  const pages = Math.max(1, Math.ceil(count / 20))
  return (
    <Modal title="Pré-visualização da linha do tempo" onClose={onClose} size="lg" footer={<button className="adm-btn adm-btn-ghost" onClick={onClose}>Fechar</button>}>
      <div className="adm-tabs" role="tablist" aria-label="O que mostrar">
        {[['', 'Configuração atual (inclui rascunhos)'], ['publico', 'Exatamente como no site']].map(([value, label]) => <button key={value || 'cfg'} type="button" role="tab" aria-selected={mode === value} className={mode === value ? 'is-active' : ''} onClick={() => { setMode(value); setPage(1) }}>{label}</button>)}
      </div>
      <p className="adm-muted">Mostra somente marcos cujo registro original está publicado e tem data conhecida. Nada é gravado.</p>
      {state.status === 'loading' && <p className="adm-muted">Carregando…</p>}
      {state.status === 'error' && <p className="adm-form-error" role="alert">{state.error.message}</p>}
      {state.data && (count === 0 ? <Empty title="Nenhum marco para exibir">Adicione e autorize marcos de registros publicados.</Empty> : <div className="tl-admin-preview">
        <p className="adm-muted">{fmtNumber(count)} {count === 1 ? 'marco' : 'marcos'} em ordem cronológica.</p>
        <TimelineList items={state.data.results} preview />
        {pages > 1 && <div className="adm-actionbar"><button className="adm-btn adm-btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button><span className="adm-muted">Página {page} de {pages}</span><button className="adm-btn adm-btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Próxima</button></div>}
      </div>)}
    </Modal>
  )
}

export function TimelineAdminPage() {
  const { can } = useAdmin()
  const toast = useToast()
  const [filters, setFilter, { clear }] = useUrlFilters(TL_DEFAULTS, TL_ALLOWED)
  const debounced = useDebounced(filters.search)
  const params = useMemo(() => ({ ...filters, search: debounced }), [filters, debounced])
  const list = useAdminList('/timeline/', params, { sizes: PAGE_SIZES })
  const [periods, setPeriods] = useState([])
  const [action, setAction] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.get('/periods/?page_size=200').then(d => setPeriods(d.results ?? d)).catch(() => {}) }, [])
  const canPublish = can('articles.publish_timelineentry')
  const canFeature = can('articles.feature_timelineentry')
  const canRemove = can('articles.change_timelineentry')
  const hasFilters = Boolean(filters.search || filters.status || filters.visibility || filters.kind || filters.period || filters.featured || filters.ordering !== TL_DEFAULTS.ordering)
  const run = async () => {
    const { type, item } = action
    setBusy(true)
    try {
      if (type === 'delete') { await api.del(`/timeline/${item.id}/`); toast('Marco removido da linha do tempo. O registro original não foi alterado.') }
      if (type === 'publish') { await api.post(`/timeline/${item.id}/publish/`); toast('Apresentação autorizada.') }
      if (type === 'unpublish') { await api.post(`/timeline/${item.id}/unpublish/`); toast('Marco retirado da apresentação pública.') }
      list.reload()
    } catch (error) { toast(error.message, 'error') } finally { setAction(null); setBusy(false) }
  }
  const feature = async (item, changes) => {
    try { await api.patch(`/timeline/${item.id}/`, { ...changes, expected_updated_at: item.updated_at }); list.reload() } catch (error) { toast(error.message, 'error') }
  }
  const texts = {
    delete: { title: 'Remover marco', label: 'Remover da linha do tempo', tone: 'danger', body: e => <>Remover o marco <b>{e.kind_label}: {e.source.title}</b>? Somente a associação é removida; o {e.source.type === 'event' ? 'evento' : 'personagem'} continua cadastrado.</> },
    publish: { title: 'Autorizar apresentação', label: 'Autorizar', tone: 'primary', body: e => <>Autorizar <b>{e.kind_label}: {e.source.title}</b> na linha do tempo pública? Ele aparecerá enquanto o registro original estiver publicado.</> },
    unpublish: { title: 'Retirar da apresentação', label: 'Retirar', tone: 'danger', body: e => <>Retirar <b>{e.kind_label}: {e.source.title}</b> da linha do tempo pública? O marco volta para rascunho.</> },
  }
  return (
    <>
      <PageHeader title="Linha do tempo" subtitle="Escolha quais eventos, nascimentos e falecimentos formam a cronologia pública."
        actions={<>
          <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setDialog('preview')}><Eye size={15} aria-hidden="true" /> Pré-visualizar</button>
          <a className="adm-btn adm-btn-ghost" href="/linha-do-tempo" target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" /> Ver no site</a>
          {can('articles.add_timelineentry') && <button type="button" className="adm-btn adm-btn-primary" onClick={() => setDialog('add')}><Plus size={16} aria-hidden="true" /> Adicionar</button>}
        </>} />
      <Card>
        <p className="adm-muted">A posição de cada marco vem das datas do registro original, nunca alteradas aqui. O destaque e a prioridade realçam o marco, mas não mudam a ordem cronológica.</p>
        <div className="adm-filters">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="tl-adm-search">Pesquisar marcos</label><input id="tl-adm-search" className={filters.search ? 'has-clear' : ''} placeholder="Pesquisar por título ou nome (com ou sem acentos)" value={filters.search} onChange={e => setFilter('search', e.target.value)} />{filters.search && <button type="button" className="adm-clear" aria-label="Limpar pesquisa" onClick={() => setFilter('search', '')}><X size={15} /></button>}</div>
          <select aria-label="Tipo de marco" value={filters.kind} onChange={e => setFilter('kind', e.target.value)}><option value="">Todos os tipos de marco</option>{ENTRY_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
          {periods.length > 0 && <select aria-label="Período" value={filters.period} onChange={e => setFilter('period', e.target.value)}><option value="">Todos os períodos</option>{periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          <select aria-label="Apresentação" value={filters.status} onChange={e => setFilter('status', e.target.value)}><option value="">Autorizados e rascunhos</option><option value="published">Autorizados</option><option value="draft">Rascunhos</option></select>
          <select aria-label="Visibilidade" value={filters.visibility} onChange={e => setFilter('visibility', e.target.value)}><option value="">Visíveis e ocultos</option><option value="public">Visíveis no site</option><option value="hidden">Ocultos no site</option></select>
          <select aria-label="Destaque" value={filters.featured} onChange={e => setFilter('featured', e.target.value)}><option value="">Com e sem destaque</option><option value="1">Somente em destaque</option></select>
          <select aria-label="Ordenação" value={filters.ordering} onChange={e => setFilter('ordering', e.target.value)}><option value="tl_key">Cronologia histórica</option><option value="-updated_at">Alterados recentemente</option><option value="-priority">Prioridade do destaque</option></select>
          {hasFilters && <button type="button" className="adm-btn adm-btn-ghost adm-clear-filters" onClick={clear}><FilterX size={16} aria-hidden="true" /> Limpar filtros</button>}
        </div>
        <ListState list={list} empty={<Empty title="Nenhum marco encontrado">{hasFilters ? 'Ajuste os filtros para ampliar a busca.' : 'Use “Adicionar” para incluir eventos e personagens já cadastrados.'}</Empty>}>
          <div className="adm-table-wrap">
            <table className={`adm-table ${list.status === 'refreshing' ? 'is-refreshing' : ''}`}>
              <thead><tr><th>Data</th><th>Marco</th><th>Registro original</th><th>Apresentação</th><th>Destaque</th><th className="adm-th-actions">Ações</th></tr></thead>
              <tbody>{list.rows.map(e => (
                <tr key={e.id}>
                  <td data-label="Data"><b>{e.date.label || 'Data desconhecida'}</b></td>
                  <td data-label="Marco"><span className="adm-iconcell">{e.source.image ? <img className="adm-thumb-event" src={e.source.image} alt="" /> : <span className="adm-refs-noimg"><ImageIcon size={15} aria-hidden="true" /></span>}<span><b>{e.source.title}{e.featured ? ' ★' : ''}</b><small>{e.kind_label}</small></span></span></td>
                  <td data-label="Registro original">{e.source.subtitle}<small className="adm-cell-sub">{e.source.period || 'Sem período'} · <Badge tone={statusTone(e.source.status)}>{STATUS_LABELS[e.source.status]}</Badge></small></td>
                  <td data-label="Apresentação"><Badge tone={e.public ? 'green' : e.status === 'published' ? 'gold' : 'neutral'}>{e.public ? 'Visível no site' : e.status === 'published' ? 'Autorizado, oculto' : 'Rascunho'}</Badge>{e.issues.filter(i => !i.includes('autorizada')).map(i => <small key={i} className="adm-cell-sub">{i}</small>)}</td>
                  <td data-label="Destaque">{canFeature
                    ? <span className="adm-tl-feature"><button type="button" className={`adm-act ${e.featured ? 'adm-act-publish' : ''}`} aria-pressed={e.featured} title={e.featured ? 'Remover destaque' : 'Destacar'} aria-label={`${e.featured ? 'Remover destaque de' : 'Destacar'} ${e.source.title}`} onClick={() => feature(e, { featured: !e.featured })}><Star size={16} fill={e.featured ? 'currentColor' : 'none'} /></button>
                      <select aria-label={`Prioridade de ${e.source.title}`} value={e.priority} onChange={ev => feature(e, { priority: Number(ev.target.value) })}>{Array.from({ length: 10 }, (_, n) => <option key={n} value={n}>{n === 0 ? 'Prioridade 0' : `Prioridade ${n}`}</option>)}</select></span>
                    : <span className="adm-muted">{e.featured ? `Em destaque · ${e.priority}` : '—'}</span>}</td>
                  <td className="adm-actions-cell"><div className="adm-actions">
                    {can(e.source.type === 'event' ? 'articles.change_event' : 'articles.change_person') ? <Link className="adm-act adm-act-edit" to={e.source.admin_url} title="Abrir registro original" aria-label={`Abrir o cadastro de ${e.source.title}`}><Pencil size={16} /></Link> : <span className="adm-act-slot" />}
                    {e.source.public_url ? <a className="adm-act adm-act-view" href={e.source.public_url} target="_blank" rel="noopener noreferrer" title="Ver no site" aria-label={`Ver ${e.source.title} no site`}><ExternalLink size={16} /></a> : <span className="adm-act-slot" />}
                    {canPublish ? (e.status === 'published'
                      ? <button className="adm-act adm-act-unpublish" title="Retirar da apresentação" aria-label={`Retirar ${e.source.title} da apresentação`} onClick={() => setAction({ type: 'unpublish', item: e })}><EyeOff size={16} /></button>
                      : <button className="adm-act adm-act-publish" title="Autorizar apresentação" aria-label={`Autorizar ${e.source.title}`} onClick={() => setAction({ type: 'publish', item: e })}><Globe size={16} /></button>) : <span className="adm-act-slot" />}
                    {canRemove && e.status !== 'published' ? <button className="adm-act adm-act-delete" title="Remover marco" aria-label={`Remover o marco de ${e.source.title}`} onClick={() => setAction({ type: 'delete', item: e })}><Trash2 size={16} /></button> : <span className="adm-act-slot" />}
                  </div></td>
                </tr>))}</tbody>
            </table>
          </div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {action && <ConfirmDialog title={texts[action.type].title} confirmLabel={texts[action.type].label} tone={texts[action.type].tone} busy={busy} onConfirm={run} onCancel={() => setAction(null)}>{texts[action.type].body(action.item)}</ConfirmDialog>}
      {dialog === 'add' && <TimelineAddDialog onClose={() => setDialog(null)} onAdded={list.reload} />}
      {dialog === 'preview' && <TimelinePreviewDialog onClose={() => setDialog(null)} />}
    </>
  )
}

// ---------------------------------------------------------------- Documentos históricos (Etapa E · migration 0016)
const DOC_DEFAULTS = { search: '', status: '', doc_type: '', period: '', area: '', featured: '', ordering: '-updated_at' }
const DOC_ALLOWED = { status: ['published', 'draft', 'review'], featured: ['1'], ordering: ['-updated_at', '-published_at', 'sort_key', 'start_sort'] }

export function DocumentsAdminPage() {
  const { can } = useAdmin()
  const toast = useToast()
  const [filters, setFilter, { clear }] = useUrlFilters(DOC_DEFAULTS, DOC_ALLOWED)
  const debounced = useDebounced(filters.search)
  const params = useMemo(() => ({ ...filters, search: debounced }), [filters, debounced])
  const list = useAdminList('/documents/', params, { sizes: PAGE_SIZES })
  const [periods, setPeriods] = useState([])
  const [areas, setAreas] = useState([])
  const [types, setTypes] = useState([])
  const [action, setAction] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.get('/periods/?page_size=200').then(d => setPeriods(d.results ?? d)).catch(() => {})
    api.get('/areas/?page_size=200').then(d => setAreas(d.results ?? d)).catch(() => {})
    api.get('/document-types/?page_size=200').then(d => setTypes(d.results ?? d)).catch(() => {})
  }, [])
  const hasFilters = Boolean(filters.search || filters.status || filters.doc_type || filters.period || filters.area || filters.featured || filters.ordering !== DOC_DEFAULTS.ordering)
  const run = async () => {
    const { type, item } = action
    setBusy(true)
    try {
      if (type === 'delete') { await api.del(`/documents/${item.id}/`); toast('Documento excluído.') }
      if (type === 'publish') { await api.post(`/documents/${item.id}/publish/`); toast('Documento publicado.') }
      if (type === 'unpublish') { await api.post(`/documents/${item.id}/unpublish/`); toast('Documento despublicado. Voltou para rascunho.') }
      list.reload()
    } catch (error) { toast(error.message, 'error') } finally { setAction(null); setBusy(false) }
  }
  const texts = {
    delete: { title: 'Excluir documento', label: 'Excluir definitivamente', tone: 'danger', body: d => <>Excluir <b>{d.title}</b>? As associações e o arquivo PDF deste documento também serão removidos (os registros associados permanecem). Esta ação não pode ser desfeita.</> },
    publish: { title: 'Publicar documento', label: 'Publicar', tone: 'primary', body: d => <>Publicar <b>{d.title}</b>? A ficha ficará visível para todos os leitores; textos, imagens e arquivo com direitos pendentes continuam ocultos.</> },
    unpublish: { title: 'Despublicar documento', label: 'Despublicar', tone: 'danger', body: d => <>Despublicar <b>{d.title}</b>? Ele deixará de aparecer no site e voltará para rascunho.</> },
  }
  const pending = d => Object.values(d.rights_check || {}).filter(c => !c.public).length
  return (
    <>
      <PageHeader title="Documentos históricos" subtitle="Fontes primárias com procedência, direitos por aspecto, transcrições, traduções e contexto editorial." actions={<>
        {can('articles.view_documenttype') && <Link className="adm-btn adm-btn-ghost" to="/painel-admin/documentos/tipos">Tipos de documento</Link>}
        {can('articles.add_historicaldocument') && <Link className="adm-btn adm-btn-primary" to="/painel-admin/documentos/novo"><Plus size={16} aria-hidden="true" /> Novo documento</Link>}
      </>} />
      <Card>
        <div className="adm-filters">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="doc-search">Pesquisar documentos</label><input id="doc-search" className={filters.search ? 'has-clear' : ''} placeholder="Pesquisar título, título original ou resumo (com ou sem acentos)" value={filters.search} onChange={e => setFilter('search', e.target.value)} />{filters.search && <button type="button" className="adm-clear" aria-label="Limpar pesquisa" onClick={() => setFilter('search', '')}><X size={15} /></button>}</div>
          <select aria-label="Situação" value={filters.status} onChange={e => setFilter('status', e.target.value)}><option value="">Todas as situações</option><option value="published">Publicados</option><option value="draft">Rascunhos</option></select>
          {types.length > 0 && <select aria-label="Tipo" value={filters.doc_type} onChange={e => setFilter('doc_type', e.target.value)}><option value="">Todos os tipos</option>{types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
          {periods.length > 0 && <select aria-label="Período" value={filters.period} onChange={e => setFilter('period', e.target.value)}><option value="">Todos os períodos</option>{periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          {areas.length > 0 && <select aria-label="Área" value={filters.area} onChange={e => setFilter('area', e.target.value)}><option value="">Todas as áreas</option>{areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
          <select aria-label="Destaque" value={filters.featured} onChange={e => setFilter('featured', e.target.value)}><option value="">Com e sem destaque</option><option value="1">Somente em destaque</option></select>
          <select aria-label="Ordenação" value={filters.ordering} onChange={e => setFilter('ordering', e.target.value)}><option value="-updated_at">Alterados recentemente</option><option value="-published_at">Publicação mais recente</option><option value="start_sort">Cronologia histórica</option><option value="sort_key">Título (A–Z)</option></select>
          {hasFilters && <button type="button" className="adm-btn adm-btn-ghost adm-clear-filters" onClick={clear}><FilterX size={16} aria-hidden="true" /> Limpar filtros</button>}
        </div>
        <ListState list={list} empty={<Empty title="Nenhum documento encontrado">{hasFilters ? 'Ajuste os filtros para ampliar a busca.' : 'O módulo começa vazio: cadastre documentos somente com procedência e direitos verificáveis.'}</Empty>}>
          <div className="adm-table-wrap">
            <table className={`adm-table ${list.status === 'refreshing' ? 'is-refreshing' : ''}`}>
              <thead><tr><th>Documento</th><th>Tipo e data</th><th>Direitos</th><th>Situação</th><th>Publicação</th><th className="adm-th-actions">Ações</th></tr></thead>
              <tbody>{list.rows.map(d => (
                <tr key={d.id}>
                  <td data-label="Documento"><span className="adm-iconcell">{d.cover?.url ? <img className="adm-thumb-event" src={d.cover.url} alt="" /> : <span className="adm-refs-noimg"><ImageIcon size={15} aria-hidden="true" /></span>}<span><b>{d.title}{d.featured ? ' ★' : ''}</b><small>{d.author_name || d.summary || 'Sem resumo'}</small></span></span></td>
                  <td data-label="Tipo e data">{d.type_detail?.name || 'Sem tipo'}<small className="adm-cell-sub">{eventRange(d.dates) || 'Sem data'}{d.period_detail ? ` · ${d.period_detail.name}` : ''}</small></td>
                  <td data-label="Direitos">{pending(d) ? `${pending(d)} aspecto(s) pendente(s)` : 'Verificados'}<small className="adm-cell-sub">{d.file_info ? `PDF ${d.file_info.public ? 'disponível' : 'privado'}` : 'Sem arquivo'}</small></td>
                  <td data-label="Situação"><Badge tone={statusTone(d.status)}>{STATUS_LABELS[d.status]}</Badge></td>
                  <td data-label="Publicação">{fmtDate(d.published_at)}</td>
                  <td className="adm-actions-cell"><div className="adm-actions">
                    {can('articles.change_historicaldocument') ? <Link className="adm-act adm-act-edit" to={`/painel-admin/documentos/${d.id}/editar`} title="Editar" aria-label={`Editar ${d.title}`}><Pencil size={16} /></Link> : <span className="adm-act-slot" />}
                    {d.public_url ? <a className="adm-act adm-act-view" href={d.public_url} target="_blank" rel="noopener noreferrer" title="Ver no site" aria-label={`Ver ${d.title} no site`}><ExternalLink size={16} /></a> : <span className="adm-act-slot" />}
                    {can('articles.publish_historicaldocument') ? (d.status === 'published'
                      ? <button className="adm-act adm-act-unpublish" title="Despublicar" aria-label={`Despublicar ${d.title}`} onClick={() => setAction({ type: 'unpublish', item: d })}><EyeOff size={16} /></button>
                      : <button className="adm-act adm-act-publish" title="Publicar" aria-label={`Publicar ${d.title}`} onClick={() => setAction({ type: 'publish', item: d })}><Globe size={16} /></button>) : <span className="adm-act-slot" />}
                    {can('articles.delete_historicaldocument') ? <button className="adm-act adm-act-delete" title="Excluir" aria-label={`Excluir ${d.title}`} onClick={() => setAction({ type: 'delete', item: d })}><Trash2 size={16} /></button> : <span className="adm-act-slot" />}
                  </div></td>
                </tr>))}</tbody>
            </table>
          </div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {action && <ConfirmDialog title={texts[action.type].title} confirmLabel={texts[action.type].label} tone={texts[action.type].tone} busy={busy} onConfirm={run} onCancel={() => setAction(null)}>{texts[action.type].body(action.item)}</ConfirmDialog>}
    </>
  )
}

export function DocumentTypesPage() {
  const { can } = useAdmin()
  const list = useAdminList('/document-types/', {}, { sizes: PAGE_SIZES, url: false })
  const crud = useCrud('/document-types/', list.reload, 'Tipo')
  return (
    <>
      <PageHeader title="Tipos de documento" subtitle="Lista flexível: novos tipos podem ser cadastrados sem alterar o sistema." actions={can('articles.add_documenttype') && <button className="adm-btn adm-btn-primary" onClick={() => crud.setEditing({})}><Plus size={16} aria-hidden="true" /> Novo tipo</button>} />
      <Card>
        <ListState list={list} empty={<Empty title="Nenhum tipo cadastrado" />}>
          <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Tipo</th><th>Ordem</th><th>Documentos</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{list.rows.map(t => <tr key={t.id}>
              <td data-label="Tipo"><b>{t.name}</b><small className="adm-cell-sub">{t.slug}</small></td><td data-label="Ordem">{t.order}</td><td data-label="Documentos">{fmtNumber(t.documents_count)}</td>
              <td className="adm-row-actions">
                {can('articles.change_documenttype') && <button className="adm-icon-btn" aria-label={`Editar ${t.name}`} title="Editar" onClick={() => crud.setEditing(t)}><Pencil size={16} /></button>}
                {can('articles.delete_documenttype') && <button className="adm-icon-btn adm-danger" aria-label={`Excluir ${t.name}`} title="Excluir" onClick={() => crud.setRemoving(t)}><Trash2 size={16} /></button>}
              </td></tr>)}</tbody></table></div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {crud.editing && <AreaForm initial={crud.editing} state={crud.state} onSave={crud.save} onClose={crud.close} title={crud.editing.id ? 'Editar tipo de documento' : 'Novo tipo de documento'} />}
      {crud.removing && <ConfirmDialog title="Excluir tipo" tone="danger" confirmLabel="Excluir" busy={crud.state.busy} onConfirm={crud.remove} onCancel={() => crud.setRemoving(null)}>Excluir <b>{crud.removing.name}</b>? {crud.removing.documents_count > 0 ? 'Há documentos deste tipo: a exclusão será recusada.' : 'Esta ação não pode ser desfeita.'}</ConfirmDialog>}
    </>
  )
}
