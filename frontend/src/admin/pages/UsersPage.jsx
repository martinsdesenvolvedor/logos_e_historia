import { useEffect, useMemo, useState } from 'react'
import { Search, ShieldCheck, UserCog } from 'lucide-react'
import { api } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { Badge, Card, ConfirmDialog, Empty, ListState, Modal, PAGE_SIZES, PageHeader, Pagination, fmtDate, useAdminList, useDebounced, useToast } from '../ui'

export default function UsersPage() {
  const { can, caps } = useAdmin()
  const toast = useToast()
  const [filters, setFilters] = useState({ search: '', active: '', staff: '' })
  const debounced = useDebounced(filters.search)
  const params = useMemo(() => ({ ...filters, search: debounced }), [filters, debounced])
  const list = useAdminList('/users/', params, { sizes: PAGE_SIZES })
  const [groups, setGroups] = useState([])
  const [toggling, setToggling] = useState(null)
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.get('/users/groups/').then(setGroups).catch(() => {}) }, [])
  const set = (key, value) => setFilters(current => ({ ...current, [key]: value }))

  const patch = async (user, body, message) => {
    setBusy(true)
    try { await api.patch(`/users/${user.id}/`, body); toast(message); list.reload(); setToggling(null); setEditing(null) } catch (error) { toast(error.message, 'error'); setToggling(null) } finally { setBusy(false) }
  }

  return (
    <>
      <PageHeader title="Usuários" subtitle="Leitores e equipe do portal. Senhas nunca são exibidas ou alteradas aqui." />
      <Card>
        <div className="adm-filters">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="us-search">Pesquisar usuários</label><input id="us-search" placeholder="Pesquisar por nome ou e-mail" value={filters.search} onChange={e => set('search', e.target.value)} /></div>
          <select aria-label="Situação" value={filters.active} onChange={e => set('active', e.target.value)}><option value="">Todas as situações</option><option value="true">Ativos</option><option value="false">Inativos</option></select>
          <select aria-label="Perfil" value={filters.staff} onChange={e => set('staff', e.target.value)}><option value="">Todos os perfis</option><option value="true">Equipe</option><option value="false">Leitores</option></select>
        </div>
        <ListState list={list} empty={<Empty title="Nenhum usuário encontrado" />}>
          <div className="adm-table-wrap"><table className="adm-table">
            <thead><tr><th>Usuário</th><th>Perfil</th><th>Situação</th><th>Cadastro</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{list.rows.map(user => (
              <tr key={user.id}>
                <td data-label="Usuário"><b>{user.name || 'Sem nome'}</b><small>{user.email || 'sem e-mail'}</small></td>
                <td data-label="Perfil">{user.is_superuser ? <Badge tone="gold">Superusuário</Badge> : user.is_staff ? <>{user.group_names.length ? user.group_names.map(g => <Badge key={g} tone="gold">{g}</Badge>) : <Badge>Equipe</Badge>}</> : <Badge>Leitor</Badge>}</td>
                <td data-label="Situação"><Badge tone={user.is_active ? 'green' : 'red'}>{user.is_active ? 'Ativo' : 'Inativo'}</Badge></td>
                <td data-label="Cadastro">{fmtDate(user.date_joined)}</td>
                <td className="adm-row-actions">
                  {caps?.is_superuser && !user.is_superuser && <button className="adm-btn adm-btn-ghost" onClick={() => setEditing(user)}><UserCog size={15} aria-hidden="true" /> Acesso</button>}
                  {can('auth.change_user') && !user.is_superuser && <button className="adm-btn adm-btn-ghost" onClick={() => setToggling(user)}>{user.is_active ? 'Desativar' : 'Ativar'}</button>}
                </td>
              </tr>))}</tbody>
          </table></div>
          <Pagination list={list} />
        </ListState>
      </Card>
      {toggling && <ConfirmDialog title={toggling.is_active ? 'Desativar usuário' : 'Ativar usuário'} tone={toggling.is_active ? 'danger' : 'primary'} confirmLabel={toggling.is_active ? 'Desativar' : 'Ativar'} busy={busy} onCancel={() => setToggling(null)} onConfirm={() => patch(toggling, { is_active: !toggling.is_active }, toggling.is_active ? 'Usuário desativado.' : 'Usuário ativado.')}>{toggling.is_active ? <>Desativar <b>{toggling.name || toggling.email}</b>? Ele não conseguirá entrar no site nem no painel. Comentários e dados são preservados.</> : <>Reativar <b>{toggling.name || toggling.email}</b>?</>}</ConfirmDialog>}
      {editing && <AccessModal user={editing} groups={groups} busy={busy} onClose={() => setEditing(null)} onSave={body => patch(editing, body, 'Acesso atualizado.')} />}
    </>
  )
}

function AccessModal({ user, groups, busy, onClose, onSave }) {
  const [staff, setStaff] = useState(user.is_staff)
  const [selected, setSelected] = useState(user.groups)
  const toggle = id => setSelected(current => (current.includes(id) ? current.filter(g => g !== id) : [...current, id]))
  return (
    <Modal title="Perfil de acesso" onClose={onClose} footer={<><button className="adm-btn adm-btn-ghost" onClick={onClose}>Cancelar</button><button className="adm-btn adm-btn-primary" disabled={busy} onClick={() => onSave({ is_staff: staff, groups: staff ? selected : [] })}><ShieldCheck size={15} aria-hidden="true" /> {busy ? 'Salvando…' : 'Salvar'}</button></>}>
      <p className="adm-muted">{user.name || user.email}</p>
      <label className="adm-check"><input type="checkbox" checked={staff} onChange={e => setStaff(e.target.checked)} /> Pertence à equipe (pode entrar no painel)</label>
      <fieldset className="adm-fieldset" disabled={!staff}>
        <legend>Grupos de permissão</legend>
        {groups.length === 0 ? <p className="adm-muted">Nenhum grupo cadastrado. Execute o comando setup_admin_groups no servidor.</p> : groups.map(group => <label className="adm-check" key={group.id}><input type="checkbox" checked={selected.includes(group.id)} onChange={() => toggle(group.id)} /> {group.name}</label>)}
      </fieldset>
      <p className="adm-muted">Superusuários não podem ser alterados por esta tela, e ninguém altera o próprio acesso.</p>
    </Modal>
  )
}
