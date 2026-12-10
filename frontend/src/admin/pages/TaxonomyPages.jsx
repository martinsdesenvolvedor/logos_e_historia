import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api, AdminError } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { CATEGORY_ICONS, resolveCategoryIcon } from '../../data/categoryIcons'
import { MediaPicker } from '../MediaPicker'
import { Card, ConfirmDialog, Empty, Field, ListState, Modal, PAGE_SIZES, PageHeader, Pagination, fmtNumber, useAdminList, useToast } from '../ui'

const ICON_LABELS = { 'book-open': 'Livro aberto', history: 'História', feather: 'Pena', clock: 'Relógio', landmark: 'Instituição', scroll: 'Pergaminho', library: 'Biblioteca', globe: 'Mundo', cross: 'Cruz' }

function fieldErrors(error) {
  if (!(error instanceof AdminError)) return {}
  return Object.fromEntries(Object.entries(error.data || {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.join(' ')]))
}

function useCrud(path, reload, label) {
  const toast = useToast()
  const [editing, setEditing] = useState(null) // objeto (edição) ou {} (novo)
  const [removing, setRemoving] = useState(null)
  const [state, setState] = useState({ busy: false, errors: {}, message: '' })
  const save = async values => {
    setState({ busy: true, errors: {}, message: '' })
    try {
      if (editing.id) await api.patch(`${path}${editing.id}/`, values); else await api.post(path, values)
      toast(`${label} ${editing.id ? 'atualizado(a)' : 'criado(a)'}.`)
      setEditing(null); reload()
    } catch (error) { setState({ busy: false, errors: fieldErrors(error), message: error.message }); return }
    setState({ busy: false, errors: {}, message: '' })
  }
  const remove = async () => {
    setState(s => ({ ...s, busy: true }))
    try { await api.del(`${path}${removing.id}/`); toast(`${label} excluído(a).`); setRemoving(null); reload() } catch (error) { toast(error.message, 'error'); setRemoving(null) }
    setState({ busy: false, errors: {}, message: '' })
  }
  return { editing, setEditing, removing, setRemoving, state, save, remove, close: () => { setEditing(null); setState({ busy: false, errors: {}, message: '' }) } }
}

export function CategoriesPage() {
  const { can } = useAdmin()
  const [params, setParams] = useSearchParams()
  const list = useAdminList('/categories/', {}, { sizes: PAGE_SIZES })
  const crud = useCrud('/categories/', list.reload, 'Categoria')
  useEffect(() => { if (params.get('novo') && can('articles.add_category')) { crud.setEditing({}); setParams({}, { replace: true }) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHeader title="Categorias" subtitle="Grandes áreas de conhecimento que organizam os temas e artigos." actions={can('articles.add_category') && <button className="adm-btn adm-btn-primary" onClick={() => crud.setEditing({})}><Plus size={16} aria-hidden="true" /> Nova categoria</button>} />
      <Card>
        <ListState list={list} empty={<Empty title="Nenhuma categoria cadastrada">Crie uma categoria para começar a organizar os temas.</Empty>}>
          <div className="adm-table-wrap"><table className="adm-table">
            <thead><tr><th>Categoria</th><th>Endereço</th><th>Ordem</th><th>Temas</th><th>Artigos</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{list.rows.map(category => { const Icon = resolveCategoryIcon(category); return (
              <tr key={category.id}>
                <td data-label="Categoria"><span className="adm-iconcell"><Icon size={18} aria-hidden="true" /><span><b>{category.name}</b><small>{category.description || 'Sem descrição'}</small></span></span></td>
                <td data-label="Endereço"><code>/{category.slug}</code></td><td data-label="Ordem">{category.order}</td><td data-label="Temas">{fmtNumber(category.theme_count)}</td><td data-label="Artigos">{fmtNumber(category.article_count)}</td>
                <td className="adm-row-actions">
                  {can('articles.change_category') && <button className="adm-icon-btn" title="Editar" aria-label={`Editar ${category.name}`} onClick={() => crud.setEditing(category)}><Pencil size={16} /></button>}
                  {can('articles.delete_category') && <button className="adm-icon-btn adm-danger" title="Excluir" aria-label={`Excluir ${category.name}`} onClick={() => crud.setRemoving(category)}><Trash2 size={16} /></button>}
                </td>
              </tr>) })}</tbody>
          </table></div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {crud.editing && <CategoryForm initial={crud.editing} state={crud.state} onSave={crud.save} onClose={crud.close} />}
      {crud.removing && <ConfirmDialog title="Excluir categoria" tone="danger" confirmLabel="Excluir" busy={crud.state.busy} onConfirm={crud.remove} onCancel={() => crud.setRemoving(null)}>Excluir a categoria <b>{crud.removing.name}</b>? {crud.removing.theme_count > 0 ? 'Ela possui temas e a exclusão será recusada.' : 'Esta ação não pode ser desfeita.'}</ConfirmDialog>}
    </>
  )
}

function CategoryForm({ initial, state, onSave, onClose }) {
  const [v, setV] = useState({ name: initial.name || '', slug: initial.slug || '', description: initial.description || '', icon: initial.icon && CATEGORY_ICONS[initial.icon] ? initial.icon : '', order: initial.order ?? 0 })
  const set = (key, value) => setV(current => ({ ...current, [key]: value }))
  const Icon = CATEGORY_ICONS[v.icon] || resolveCategoryIcon({ slug: initial.slug })
  return (
    <Modal title={initial.id ? 'Editar categoria' : 'Nova categoria'} onClose={onClose} footer={<><button className="adm-btn adm-btn-ghost" onClick={onClose}>Cancelar</button><button className="adm-btn adm-btn-primary" disabled={state.busy || !v.name.trim()} onClick={() => onSave({ ...v, order: Number(v.order) || 0 })}>{state.busy ? 'Salvando…' : 'Salvar'}</button></>}>
      {state.message && !Object.keys(state.errors).length && <p className="adm-form-error" role="alert">{state.message}</p>}
      <Field label="Nome" htmlFor="cat-name" error={state.errors.name}><input id="cat-name" value={v.name} onChange={e => set('name', e.target.value)} maxLength={100} /></Field>
      <Field label="Endereço na URL" htmlFor="cat-slug" hint="Deixe em branco para gerar a partir do nome. Alterar o endereço muda os links dos filtros." error={state.errors.slug}><input id="cat-slug" value={v.slug} onChange={e => set('slug', e.target.value)} maxLength={50} /></Field>
      <Field label="Descrição" htmlFor="cat-desc" error={state.errors.description}><textarea id="cat-desc" rows={3} value={v.description} onChange={e => set('description', e.target.value)} /></Field>
      <div className="adm-two">
        <Field label="Ícone" htmlFor="cat-icon" hint="Sem escolha, o site usa um ícone genérico." error={state.errors.icon}>
          <div className="adm-icon-select"><span aria-hidden="true"><Icon size={18} /></span><select id="cat-icon" value={v.icon} onChange={e => set('icon', e.target.value)}><option value="">Ícone genérico</option>{Object.keys(CATEGORY_ICONS).map(key => <option key={key} value={key}>{ICON_LABELS[key] || key}</option>)}</select></div>
        </Field>
        <Field label="Ordem de exibição" htmlFor="cat-order" hint="Menor número aparece primeiro." error={state.errors.order}><input id="cat-order" type="number" min="0" value={v.order} onChange={e => set('order', e.target.value)} /></Field>
      </div>
    </Modal>
  )
}

export function ThemesPage() {
  const { can } = useAdmin()
  const [params, setParams] = useSearchParams()
  const [categories, setCategories] = useState([])
  const list = useAdminList('/themes/', {}, { sizes: PAGE_SIZES })
  const crud = useCrud('/themes/', list.reload, 'Tema')
  useEffect(() => { api.get('/categories/').then(setCategories).catch(() => {}) }, [])
  useEffect(() => { if (params.get('novo') && can('articles.add_theme')) { crud.setEditing({}); setParams({}, { replace: true }) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHeader title="Temas" subtitle="Conjuntos organizados de artigos. O tema equivale à série do canal no YouTube." actions={can('articles.add_theme') && <button className="adm-btn adm-btn-primary" onClick={() => crud.setEditing({})}><Plus size={16} aria-hidden="true" /> Novo tema</button>} />
      <Card>
        <ListState list={list} empty={<Empty title="Nenhum tema cadastrado">Crie um tema dentro de uma categoria.</Empty>}>
          <div className="adm-table-wrap"><table className="adm-table">
            <thead><tr><th>Tema</th><th>Categoria</th><th>Artigos</th><th>Destaque</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{list.rows.map(theme => (
              <tr key={theme.id}>
                <td data-label="Tema"><b>{theme.name}</b><small>/{theme.slug}</small></td><td data-label="Categoria">{theme.category_name}</td><td data-label="Artigos">{fmtNumber(theme.article_count)}</td><td data-label="Destaque">{theme.featured ? 'Sim' : '—'}</td>
                <td className="adm-row-actions">
                  {can('articles.change_theme') && <button className="adm-icon-btn" title="Editar" aria-label={`Editar ${theme.name}`} onClick={() => crud.setEditing(theme)}><Pencil size={16} /></button>}
                  {can('articles.delete_theme') && <button className="adm-icon-btn adm-danger" title="Excluir" aria-label={`Excluir ${theme.name}`} onClick={() => crud.setRemoving(theme)}><Trash2 size={16} /></button>}
                </td>
              </tr>))}</tbody>
          </table></div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {crud.editing && <ThemeForm initial={crud.editing} categories={categories} state={crud.state} onSave={crud.save} onClose={crud.close} can={can} />}
      {crud.removing && <ConfirmDialog title="Excluir tema" tone="danger" confirmLabel="Excluir" busy={crud.state.busy} onConfirm={crud.remove} onCancel={() => crud.setRemoving(null)}>Excluir o tema <b>{crud.removing.name}</b>? {crud.removing.article_count > 0 ? 'Ele possui artigos e a exclusão será recusada.' : 'Esta ação não pode ser desfeita.'}</ConfirmDialog>}
    </>
  )
}

function ThemeForm({ initial, categories, state, onSave, onClose, can }) {
  const [v, setV] = useState({ category: initial.category ?? '', name: initial.name || '', slug: initial.slug || '', description: initial.description || '', featured: Boolean(initial.featured), youtube_playlist_url: initial.youtube_playlist_url || '', cover_asset: initial.cover_asset ?? null, cover_alt: initial.cover_alt || '', cover_credit: initial.cover_credit || '' })
  const [cover, setCover] = useState(initial.cover || null)
  const [picker, setPicker] = useState(false)
  const set = (key, value) => setV(current => ({ ...current, [key]: value }))
  return (
    <Modal title={initial.id ? 'Editar tema' : 'Novo tema'} size="lg" onClose={onClose} footer={<><button className="adm-btn adm-btn-ghost" onClick={onClose}>Cancelar</button><button className="adm-btn adm-btn-primary" disabled={state.busy || !v.name.trim() || !v.category} onClick={() => onSave({ ...v, category: Number(v.category) })}>{state.busy ? 'Salvando…' : 'Salvar'}</button></>}>
      {state.message && !Object.keys(state.errors).length && <p className="adm-form-error" role="alert">{state.message}</p>}
      <div className="adm-two">
        <Field label="Categoria" htmlFor="th-cat" error={state.errors.category}><select id="th-cat" value={v.category} onChange={e => set('category', e.target.value)}><option value="">Selecione…</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Nome do tema" htmlFor="th-name" error={state.errors.name}><input id="th-name" value={v.name} onChange={e => set('name', e.target.value)} maxLength={140} /></Field>
      </div>
      <Field label="Endereço na URL" htmlFor="th-slug" hint="Deixe em branco para gerar a partir do nome." error={state.errors.slug}><input id="th-slug" value={v.slug} onChange={e => set('slug', e.target.value)} maxLength={50} /></Field>
      <Field label="Descrição" htmlFor="th-desc" error={state.errors.description}><textarea id="th-desc" rows={3} value={v.description} onChange={e => set('description', e.target.value)} /></Field>
      <label className="adm-check"><input type="checkbox" checked={v.featured} onChange={e => set('featured', e.target.checked)} /> Tema em destaque</label>
      <Field label="Playlist da série no YouTube" htmlFor="th-yt" hint="Opcional." error={state.errors.youtube_playlist_url}><input id="th-yt" type="url" placeholder="https://www.youtube.com/playlist?list=…" value={v.youtube_playlist_url} onChange={e => set('youtube_playlist_url', e.target.value)} /></Field>
      {can('articles.view_mediaasset') && (
        <Field label="Imagem de capa" error={state.errors.cover_asset}>
          <div className="adm-cover-row">
            {cover ? <img src={cover.url} alt="" /> : <span className="adm-cover-empty">Sem capa</span>}
            <div><button type="button" className="adm-btn adm-btn-ghost" onClick={() => setPicker(true)}>{cover ? 'Trocar imagem' : 'Escolher imagem'}</button>{cover && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => { setCover(null); set('cover_asset', null) }}>Remover</button>}</div>
          </div>
          {cover && <div className="adm-two"><input aria-label="Texto alternativo da capa" placeholder="Texto alternativo" value={v.cover_alt} onChange={e => set('cover_alt', e.target.value)} maxLength={220} /><input aria-label="Crédito da capa" placeholder="Crédito" value={v.cover_credit} onChange={e => set('cover_credit', e.target.value)} maxLength={200} /></div>}
        </Field>
      )}
      {picker && <MediaPicker onClose={() => setPicker(false)} onSelect={asset => { setCover({ url: asset.url }); setV(c => ({ ...c, cover_asset: asset.id, cover_alt: c.cover_alt || asset.alt_text, cover_credit: c.cover_credit || asset.credit })); setPicker(false) }} />}
    </Modal>
  )
}
