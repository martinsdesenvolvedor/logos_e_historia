import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BookOpen, ExternalLink, Eye, EyeOff, Pencil, Plus, Search, Star, Trash2, X } from 'lucide-react'
import { api, AdminError } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { MediaPicker } from '../MediaPicker'
import { BookCard } from '../../components/BookCard'
import { safeAffiliateUrl } from '../../lib/books'
import { Badge, Card, ConfirmDialog, Empty, Field, ListState, Modal, PAGE_SIZES, PageHeader, Pagination, fmtNumber, useAdminList, useDebounced, useToast, useUrlFilters } from '../ui'

const DEFAULTS = { search: '', active: '', ordering: 'title' }
const ALLOWED = { active: ['', 'true', 'false'], ordering: ['title', '-updated_at', 'author'] }
const EMPTY = { title: '', subtitle: '', author: '', slug: '', short_description: '', description: '', cover_asset: null, cover_alt: '', affiliate_url: '', publisher: '', year: '', isbn: '', rating: '', rating_count: '', featured: false, active: true }
const SHORT_MAX = 280

function fieldErrors(error) {
  if (!(error instanceof AdminError)) return {}
  return Object.fromEntries(Object.entries(error.data || {}).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.join(' ')]))
}
const toNumberOrNull = value => (value === '' || value === null || value === undefined ? null : Number(value))

/** Bibliografia: cadastro dos livros recomendados (reutilizáveis em vários artigos), com link de afiliado. */
export default function BooksPage() {
  const { can } = useAdmin()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [filters, set] = useUrlFilters(DEFAULTS, ALLOWED)
  const debounced = useDebounced(filters.search)
  const query = useMemo(() => ({ ...filters, search: debounced }), [filters, debounced])
  const list = useAdminList('/books/', query, { sizes: PAGE_SIZES })
  const [editing, setEditing] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (params.get('novo') && can('articles.add_book')) { setEditing({}); setParams({}, { replace: true }) } }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const toggleActive = async book => {
    try { await api.patch(`/books/${book.id}/`, { active: !book.active }); toast(book.active ? 'Livro desativado: deixou de aparecer no site.' : 'Livro ativado.'); list.reload() } catch (error) { toast(error.message, 'error') }
  }
  const remove = async () => {
    setBusy(true)
    try { await api.del(`/books/${removing.id}/`); toast('Livro excluído.'); list.reload() } catch (error) { toast(error.message, 'error') } finally { setBusy(false); setRemoving(null) }
  }
  return (
    <>
      <PageHeader title="Bibliografia" subtitle="Livros recomendados: cadastre uma vez e associe a quantos artigos quiser. O botão “Saiba mais” usa o link de afiliado." actions={can('articles.add_book') && <button className="adm-btn adm-btn-primary" onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" /> Novo livro</button>} />
      <Card>
        <div className="adm-filters">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="book-search">Pesquisar livros</label><input id="book-search" className={filters.search ? 'has-clear' : ''} placeholder="Pesquisar por título, autor, editora ou ISBN" value={filters.search} onChange={event => set('search', event.target.value)} />{filters.search && <button type="button" className="adm-clear" aria-label="Limpar pesquisa" onClick={() => set('search', '')}><X size={15} /></button>}</div>
          <select aria-label="Situação" value={filters.active} onChange={event => set('active', event.target.value)}><option value="">Todos</option><option value="true">Ativos</option><option value="false">Inativos</option></select>
          <select aria-label="Ordenar" value={filters.ordering} onChange={event => set('ordering', event.target.value)}><option value="title">Título (A–Z)</option><option value="author">Autor (A–Z)</option><option value="-updated_at">Alterados recentemente</option></select>
        </div>
        <ListState list={list} empty={<Empty title={filters.search || filters.active ? 'Nenhum livro encontrado' : 'Nenhum livro cadastrado'}>{filters.search || filters.active ? 'Ajuste a pesquisa ou os filtros.' : 'Cadastre o primeiro livro da bibliografia recomendada.'}</Empty>}>
          <div className="adm-table-wrap"><table className="adm-table adm-books">
            <thead><tr><th>Livro</th><th>Editora · ano</th><th>Artigos</th><th>Situação</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{list.rows.map(book => (
              <tr key={book.id} className={book.active ? '' : 'is-muted'}>
                <td data-label="Livro"><span className="adm-bookcell">{book.cover?.url ? <img src={book.cover.url} alt="" /> : <span className="adm-bookcell-empty"><BookOpen size={16} aria-hidden="true" /></span>}<span><b>{book.title}</b><small>{book.author}</small></span></span></td>
                <td data-label="Editora · ano">{[book.publisher, book.year].filter(Boolean).join(' · ') || '—'}</td>
                <td data-label="Artigos">{fmtNumber(book.article_count)}</td>
                <td data-label="Situação"><span className="adm-badges">{book.active ? <Badge tone="green">Ativo</Badge> : <Badge>Inativo</Badge>}{book.featured && <Badge tone="gold"><Star size={11} aria-hidden="true" /> Destaque</Badge>}</span></td>
                <td className="adm-row-actions">
                  {safeAffiliateUrl(book.affiliate_url) && <a className="adm-icon-btn" href={book.affiliate_url} target="_blank" rel="noopener noreferrer" title="Testar link de afiliado" aria-label={`Testar link de afiliado de ${book.title}`}><ExternalLink size={16} /></a>}
                  {can('articles.change_book') && <button className="adm-icon-btn" title={book.active ? 'Desativar' : 'Ativar'} aria-label={`${book.active ? 'Desativar' : 'Ativar'} ${book.title}`} onClick={() => toggleActive(book)}>{book.active ? <EyeOff size={16} /> : <Eye size={16} />}</button>}
                  {can('articles.change_book') && <button className="adm-icon-btn" title="Editar" aria-label={`Editar ${book.title}`} onClick={() => setEditing(book)}><Pencil size={16} /></button>}
                  {can('articles.delete_book') && <button className="adm-icon-btn adm-danger" title="Excluir" aria-label={`Excluir ${book.title}`} onClick={() => setRemoving(book)}><Trash2 size={16} /></button>}
                </td>
              </tr>))}</tbody>
          </table></div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {editing && <BookForm initial={editing} onClose={() => setEditing(null)} onSaved={saved => { setEditing(null); toast(editing.id ? 'Livro atualizado.' : `Livro “${saved.title}” cadastrado.`); list.reload() }} canPickMedia={can('articles.view_mediaasset')} />}
      {removing && <ConfirmDialog title="Excluir livro" tone="danger" confirmLabel="Excluir" busy={busy} onConfirm={remove} onCancel={() => setRemoving(null)}>Excluir <b>{removing.title}</b>? {removing.article_count > 0 ? `Ele está em ${removing.article_count} artigo(s) e a exclusão será recusada: desative-o para tirá-lo do site.` : 'Esta ação não pode ser desfeita.'}</ConfirmDialog>}
    </>
  )
}

export function BookForm({ initial, onClose, onSaved, canPickMedia }) {
  const [v, setV] = useState(() => Object.fromEntries(Object.keys(EMPTY).map(key => [key, initial[key] === null || initial[key] === undefined ? EMPTY[key] : initial[key]])))
  const [cover, setCover] = useState(initial.cover || null)
  const [picker, setPicker] = useState(false)
  const [state, setState] = useState({ busy: false, errors: {}, message: '' })
  const set = (key, value) => setV(current => ({ ...current, [key]: value }))
  const ready = v.title.trim() && v.author.trim() && v.short_description.trim() && v.affiliate_url.trim()
  const save = async () => {
    setState({ busy: true, errors: {}, message: '' })
    const payload = { ...v, year: toNumberOrNull(v.year), rating: v.rating === '' ? null : String(v.rating).replace(',', '.'), rating_count: toNumberOrNull(v.rating_count) }
    try {
      const saved = initial.id ? await api.patch(`/books/${initial.id}/`, payload) : await api.post('/books/', payload)
      onSaved(saved)
    } catch (error) { setState({ busy: false, errors: fieldErrors(error), message: error.message }) }
  }
  const preview = { ...v, id: 0, cover: cover ? { ...cover, alt: v.cover_alt } : null, rating: v.rating === '' ? null : Number(String(v.rating).replace(',', '.')), rating_count: toNumberOrNull(v.rating_count), year: v.year || null, title: v.title || 'Título do livro', author: v.author || 'Autor', short_description: v.short_description || 'A descrição curta aparece aqui, em até duas linhas.' }
  const e = state.errors
  return (
    <Modal title={initial.id ? 'Editar livro' : 'Novo livro'} size="lg" onClose={onClose} footer={<><button className="adm-btn adm-btn-ghost" onClick={onClose}>Cancelar</button><button className="adm-btn adm-btn-primary" disabled={state.busy || !ready} onClick={save}>{state.busy ? 'Salvando…' : 'Salvar livro'}</button></>}>
      {state.message && !Object.keys(e).length && <p className="adm-form-error" role="alert">{state.message}</p>}
      <div className="adm-book-form">
        <div className="adm-book-fields">
          <Field label="Título" htmlFor="bk-title" error={e.title}><input id="bk-title" value={v.title} onChange={ev => set('title', ev.target.value)} maxLength={220} autoFocus /></Field>
          <Field label="Subtítulo" htmlFor="bk-sub" hint="Opcional." error={e.subtitle}><input id="bk-sub" value={v.subtitle} onChange={ev => set('subtitle', ev.target.value)} maxLength={240} /></Field>
          <Field label="Autor(es)" htmlFor="bk-author" error={e.author}><input id="bk-author" value={v.author} onChange={ev => set('author', ev.target.value)} maxLength={200} /></Field>
          <Field label="Descrição curta" htmlFor="bk-short" hint={`${v.short_description.length}/${SHORT_MAX} · aparece em até 2 linhas no card.`} error={e.short_description}><textarea id="bk-short" rows={2} value={v.short_description} onChange={ev => set('short_description', ev.target.value)} maxLength={SHORT_MAX} /></Field>
          <Field label="Link de afiliado" htmlFor="bk-aff" hint="Seu link de afiliado da Amazon: destino do botão “Saiba mais” (abre em nova aba)." error={e.affiliate_url}>
            <div className="adm-inline"><input id="bk-aff" type="url" placeholder="https://…" value={v.affiliate_url} onChange={ev => set('affiliate_url', ev.target.value)} maxLength={600} />{safeAffiliateUrl(v.affiliate_url) && <a className="adm-btn adm-btn-ghost" href={v.affiliate_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" /> Testar</a>}</div>
          </Field>
          {canPickMedia && <Field label="Capa do livro" error={e.cover_asset}>
            <div className="adm-cover-row">
              {cover ? <img className="adm-book-thumb" src={cover.url} alt="" /> : <span className="adm-cover-empty adm-book-thumb">Sem capa</span>}
              <div><button type="button" className="adm-btn adm-btn-ghost" onClick={() => setPicker(true)}>{cover ? 'Trocar capa' : 'Escolher ou enviar'}</button>{cover && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => { setCover(null); set('cover_asset', null) }}>Remover</button>}</div>
            </div>
            {cover && <input aria-label="Texto alternativo da capa" placeholder="Texto alternativo (opcional)" value={v.cover_alt} onChange={ev => set('cover_alt', ev.target.value)} maxLength={220} />}
          </Field>}
          <details className="adm-more" open={Boolean(initial.id && (initial.publisher || initial.year || initial.isbn || initial.rating !== null || initial.description))}>
            <summary>Mais informações (opcionais)</summary>
            <div className="adm-three">
              <Field label="Editora" htmlFor="bk-pub" error={e.publisher}><input id="bk-pub" value={v.publisher} onChange={ev => set('publisher', ev.target.value)} maxLength={160} /></Field>
              <Field label="Ano" htmlFor="bk-year" error={e.year}><input id="bk-year" type="number" min="1" max="2100" value={v.year ?? ''} onChange={ev => set('year', ev.target.value)} /></Field>
              <Field label="ISBN" htmlFor="bk-isbn" error={e.isbn}><input id="bk-isbn" value={v.isbn} onChange={ev => set('isbn', ev.target.value)} maxLength={20} /></Field>
            </div>
            <Field label="Descrição completa" htmlFor="bk-desc" error={e.description}><textarea id="bk-desc" rows={4} value={v.description} onChange={ev => set('description', ev.target.value)} /></Field>
            <Field label="Endereço (slug)" htmlFor="bk-slug" hint="Deixe em branco para gerar a partir do título e do autor." error={e.slug}><input id="bk-slug" value={v.slug} onChange={ev => set('slug', ev.target.value)} maxLength={240} /></Field>
          </details>
          <div className="adm-checks">
            <label className="adm-check"><input type="checkbox" checked={v.active} onChange={ev => set('active', ev.target.checked)} /> Ativo (aparece no site)</label>
            <label className="adm-check"><input type="checkbox" checked={v.featured} onChange={ev => set('featured', ev.target.checked)} /> Destaque da curadoria na página Bibliografia</label>
          </div>
        </div>
        <aside className="adm-book-preview" aria-label="Pré-visualização do card">
          <span className="adm-label">Como aparece no site</span>
          <div className="adm-book-preview-card"><BookCard book={preview} sizes="260px" /></div>
        </aside>
      </div>
      {picker && <MediaPicker onClose={() => setPicker(false)} onSelect={asset => { setCover({ url: asset.url, srcset: asset.srcset, width: asset.width, height: asset.height }); setV(c => ({ ...c, cover_asset: asset.id, cover_alt: c.cover_alt || asset.alt_text })); setPicker(false) }} />}
    </Modal>
  )
}
