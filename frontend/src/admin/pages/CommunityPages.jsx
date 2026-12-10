import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Copy, Download, ExternalLink, MailOpen, Mail, Search, Trash2, X } from 'lucide-react'
import { api } from '../adminApi'
import { refreshBadges, useAdmin } from '../AdminSession'
import { Badge, Card, ConfirmDialog, Empty, ListState, Modal, PageHeader, PAGE_SIZES, Pagination, STATUS_LABELS, fmtDateTime, statusTone, useAdminList, useDebounced, useToast, useUrlFilters } from '../ui'

function useRowAction(reload) {
  const toast = useToast()
  const [busyId, setBusyId] = useState(null)
  return async (id, fn, okMessage) => {
    setBusyId(id)
    try { await fn(); if (okMessage) toast(okMessage); reload(); refreshBadges() } catch (error) { toast(error.message, 'error') } finally { setBusyId(null) }
  }
}

function SearchBox({ id, value, onChange, placeholder }) {
  return <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor={id}>Pesquisar</label><input id={id} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} /></div>
}

export function CommentsPage() {
  const { can } = useAdmin()
  const [f, setF] = useUrlFilters({ status: 'pending', q: '' }, { status: ['pending', 'approved', 'rejected', 'all'] })
  const status = f.status === 'all' ? '' : f.status
  const setStatus = value => setF('status', value === '' ? 'all' : value)
  const search = f.q
  const setSearch = value => setF('q', value)
  const debounced = useDebounced(search)
  const params = useMemo(() => ({ status, search: debounced }), [status, debounced])
  const list = useAdminList('/comments/', params, { sizes: PAGE_SIZES })
  const act = useRowAction(list.reload)
  const [removing, setRemoving] = useState(null)
  return (
    <>
      <PageHeader title="Comentários" subtitle="Modere as contribuições dos leitores antes de publicá-las." />
      <Card>
        <div className="adm-filters">
          <div className="adm-tabs" role="tablist">{[['pending', 'Pendentes'], ['approved', 'Aprovados'], ['rejected', 'Rejeitados'], ['', 'Todos']].map(([key, label]) => <button key={key || 'all'} role="tab" aria-selected={status === key} className={status === key ? 'is-active' : ''} onClick={() => setStatus(key)}>{label}</button>)}</div>
          <SearchBox id="cm-search" value={search} onChange={setSearch} placeholder="Pesquisar comentário, autor ou artigo" />
        </div>
        <ListState list={list} empty={<Empty title={status === 'pending' ? 'Nenhum comentário aguardando moderação' : 'Nenhum comentário encontrado'} />}>
          <ul className="adm-comments">
            {list.rows.map(comment => (
              <li key={comment.id}>
                <div className="adm-comment-body">
                  <header><b>{comment.author}</b><Badge tone={statusTone(comment.status)}>{STATUS_LABELS[comment.status]}</Badge>{comment.parent && <Badge>Resposta</Badge>}<small>{fmtDateTime(comment.created_at)}</small></header>
                  <p>{comment.content}</p>
                  <small>Em <Link to={`/artigos/${comment.article.slug}`} target="_blank">{comment.article.title} <ExternalLink size={12} aria-hidden="true" /></Link></small>
                </div>
                <div className="adm-row-actions">
                  {can('articles.change_comment') && comment.status !== 'approved' && <button className="adm-btn adm-btn-ghost" onClick={() => act(comment.id, () => api.post(`/comments/${comment.id}/approve/`), 'Comentário aprovado.')}><Check size={15} aria-hidden="true" /> Aprovar</button>}
                  {can('articles.change_comment') && comment.status !== 'rejected' && <button className="adm-btn adm-btn-ghost" onClick={() => act(comment.id, () => api.post(`/comments/${comment.id}/reject/`), 'Comentário rejeitado.')}><X size={15} aria-hidden="true" /> Rejeitar</button>}
                  {can('articles.delete_comment') && <button className="adm-icon-btn adm-danger" aria-label="Excluir comentário" title="Excluir" onClick={() => setRemoving(comment)}><Trash2 size={16} /></button>}
                </div>
              </li>
            ))}
          </ul>
          <Pagination list={list} />
        </ListState>
      </Card>
      {removing && <ConfirmDialog title="Excluir comentário" tone="danger" confirmLabel="Excluir" onConfirm={() => { act(removing.id, () => api.del(`/comments/${removing.id}/`), 'Comentário excluído.'); setRemoving(null) }} onCancel={() => setRemoving(null)}>Excluir o comentário de <b>{removing.author}</b>? Respostas a ele também serão removidas.</ConfirmDialog>}
    </>
  )
}

export function ContactsPage() {
  const { can } = useAdmin()
  const [f, setF] = useUrlFilters({ read: '', q: '' }, { read: ['true', 'false'] })
  const read = f.read
  const setRead = value => setF('read', value)
  const search = f.q
  const setSearch = value => setF('q', value)
  const debounced = useDebounced(search)
  const params = useMemo(() => ({ read, search: debounced }), [read, debounced])
  const list = useAdminList('/contacts/', params, { sizes: PAGE_SIZES })
  const act = useRowAction(list.reload)
  const [reading, setReading] = useState(null) // cópia local: a mensagem continua aberta mesmo se sair do filtro atual
  const [removing, setRemoving] = useState(null)
  const toggleRead = item => act(item.id, async () => { await api.patch(`/contacts/${item.id}/`, { read: !item.read }); setReading(current => (current?.id === item.id ? { ...current, read: !item.read } : current)) }, item.read ? 'Marcada como não lida.' : 'Marcada como lida.')
  return (
    <>
      <PageHeader title="Contatos" subtitle="Mensagens enviadas pelo formulário de contato do portal." />
      <Card>
        <div className="adm-filters">
          <div className="adm-tabs" role="tablist">{[['', 'Todas'], ['false', 'Não lidas'], ['true', 'Lidas']].map(([key, label]) => <button key={label} role="tab" aria-selected={read === key} className={read === key ? 'is-active' : ''} onClick={() => setRead(key)}>{label}</button>)}</div>
          <SearchBox id="ct-search" value={search} onChange={setSearch} placeholder="Pesquisar nome, e-mail ou assunto" />
        </div>
        <ListState list={list} empty={<Empty title="Nenhuma mensagem encontrada" />}>
          <ul className="adm-comments">
            {list.rows.map(item => (
              <li key={item.id} className={item.read ? '' : 'is-unread'}>
                <div className="adm-comment-body">
                  <header><b>{item.subject}</b>{!item.read && <Badge tone="gold">Nova</Badge>}<small>{fmtDateTime(item.created_at)}</small></header>
                  <small>{item.name} · <a href={`mailto:${item.email}`}>{item.email}</a></small>
                  <p className="adm-clamp">{item.message}</p>
                  <button className="adm-link" onClick={() => setReading(item)}>Ler mensagem completa</button>
                </div>
                <div className="adm-row-actions">
                  {can('articles.change_contactmessage') && <button className="adm-btn adm-btn-ghost" onClick={() => toggleRead(item)}>{item.read ? <><Mail size={15} aria-hidden="true" /> Marcar como não lida</> : <><MailOpen size={15} aria-hidden="true" /> Marcar como lida</>}</button>}
                  {can('articles.delete_contactmessage') && <button className="adm-icon-btn adm-danger" aria-label="Excluir mensagem" title="Excluir" onClick={() => setRemoving(item)}><Trash2 size={16} /></button>}
                </div>
              </li>
            ))}
          </ul>
          <Pagination list={list} />
        </ListState>
      </Card>
      {reading && <ContactReader item={reading} canChange={can('articles.change_contactmessage')} onToggle={() => toggleRead(reading)} onClose={() => setReading(null)} />}
      {removing && <ConfirmDialog title="Excluir mensagem" tone="danger" confirmLabel="Excluir" onConfirm={() => { act(removing.id, () => api.del(`/contacts/${removing.id}/`), 'Mensagem excluída.'); setRemoving(null) }} onCancel={() => setRemoving(null)}>Excluir a mensagem de <b>{removing.name}</b>? Esta ação não pode ser desfeita.</ConfirmDialog>}
    </>
  )
}

export function NewsletterPage() {
  const { can } = useAdmin()
  const toast = useToast()
  const [f, setF] = useUrlFilters({ active: '', q: '' }, { active: ['true', 'false'] })
  const active = f.active
  const setActive = value => setF('active', value)
  const search = f.q
  const setSearch = value => setF('q', value)
  const debounced = useDebounced(search)
  const params = useMemo(() => ({ active, search: debounced }), [active, debounced])
  const list = useAdminList('/newsletter/', params, { sizes: PAGE_SIZES })
  const act = useRowAction(list.reload)
  const [removing, setRemoving] = useState(null)
  const exportCsv = async () => {
    try {
      const blob = await api.get('/newsletter/export/', { raw: true })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a'); link.href = url; link.download = 'newsletter.csv'; link.click(); URL.revokeObjectURL(url)
      toast('Lista exportada em CSV.')
    } catch (error) { toast(error.message, 'error') }
  }
  return (
    <>
      <PageHeader title="Newsletter" subtitle="Inscritos que aceitaram receber novidades do portal." actions={can('articles.view_newslettersubscriber') && <button className="adm-btn adm-btn-ghost" onClick={exportCsv}><Download size={16} aria-hidden="true" /> Exportar CSV</button>} />
      <Card>
        <div className="adm-filters">
          <div className="adm-tabs" role="tablist">{[['', 'Todos'], ['true', 'Ativos'], ['false', 'Inativos']].map(([key, label]) => <button key={label} role="tab" aria-selected={active === key} className={active === key ? 'is-active' : ''} onClick={() => setActive(key)}>{label}</button>)}</div>
          <SearchBox id="nl-search" value={search} onChange={setSearch} placeholder="Pesquisar e-mail" />
        </div>
        <ListState list={list} empty={<Empty title="Nenhum inscrito encontrado" />}>
          <div className="adm-table-wrap"><table className="adm-table">
            <thead><tr><th>E-mail</th><th>Situação</th><th>Consentimento</th><th>Inscrito em</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{list.rows.map(item => (
              <tr key={item.id}>
                <td data-label="E-mail">{item.email}</td><td data-label="Situação"><Badge tone={item.active ? 'green' : 'neutral'}>{item.active ? 'Ativo' : 'Inativo'}</Badge></td><td data-label="Consentimento">{item.consent ? 'Sim' : 'Não'}</td><td data-label="Inscrito em">{fmtDateTime(item.created_at)}</td>
                <td className="adm-row-actions">
                  {can('articles.change_newslettersubscriber') && <button className="adm-btn adm-btn-ghost" onClick={() => act(item.id, () => api.patch(`/newsletter/${item.id}/`, { active: !item.active }), item.active ? 'Inscrição desativada.' : 'Inscrição ativada.')}>{item.active ? 'Desativar' : 'Ativar'}</button>}
                  {can('articles.delete_newslettersubscriber') && <button className="adm-icon-btn adm-danger" aria-label={`Excluir ${item.email}`} title="Excluir" onClick={() => setRemoving(item)}><Trash2 size={16} /></button>}
                </td>
              </tr>))}</tbody>
          </table></div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {removing && <ConfirmDialog title="Excluir inscrito" tone="danger" confirmLabel="Excluir" onConfirm={() => { act(removing.id, () => api.del(`/newsletter/${removing.id}/`), 'Inscrito excluído.'); setRemoving(null) }} onCancel={() => setRemoving(null)}>Excluir <b>{removing.email}</b> da lista? Para apenas pausar os envios, use “Desativar”.</ConfirmDialog>}
    </>
  )
}

/** Leitura da mensagem: abrir não altera a situação; o conteúdo é exibido como texto puro (sem interpretar HTML). */
function ContactReader({ item, canChange, onToggle, onClose }) {
  const toast = useToast()
  const copy = async () => {
    try { await navigator.clipboard.writeText(item.email); toast('E-mail copiado.'); return } catch { /* usa o método alternativo */ }
    const area = document.createElement('textarea')
    area.value = item.email; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0'
    document.body.appendChild(area); area.select()
    const ok = document.execCommand('copy'); area.remove()
    toast(ok ? 'E-mail copiado.' : 'Não foi possível copiar o e-mail.', ok ? 'success' : 'error')
  }
  return (
    <Modal title="Mensagem de contato" size="lg" onClose={onClose} footer={<>
      <button className="adm-btn adm-btn-ghost" onClick={copy}><Copy size={15} aria-hidden="true" /> Copiar e-mail</button>
      {canChange && <button className="adm-btn adm-btn-ghost" onClick={onToggle}>{item.read ? <><Mail size={15} aria-hidden="true" /> Marcar como não lida</> : <><MailOpen size={15} aria-hidden="true" /> Marcar como lida</>}</button>}
      <button className="adm-btn adm-btn-primary" onClick={onClose}>Fechar</button>
    </>}>
      <div className="adm-reader">
        <h3 className="adm-reader-subject">{item.subject}</h3>
        <dl className="adm-meta adm-reader-meta">
          <div><dt>Remetente</dt><dd>{item.name}</dd></div>
          <div><dt>E-mail</dt><dd><a href={`mailto:${item.email}`}>{item.email}</a></dd></div>
          <div><dt>Recebida em</dt><dd>{fmtDateTime(item.created_at)}</dd></div>
          <div><dt>Situação</dt><dd><Badge tone={item.read ? 'neutral' : 'gold'}>{item.read ? 'Lida' : 'Não lida'}</Badge></dd></div>
        </dl>
        <div className="adm-reader-body" tabIndex={0} aria-label="Conteúdo da mensagem">{item.message}</div>
      </div>
    </Modal>
  )
}
