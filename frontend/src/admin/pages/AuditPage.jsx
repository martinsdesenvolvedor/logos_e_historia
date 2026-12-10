import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { Badge, Card, Empty, ListState, PageHeader, Pagination, fmtDateTime, useAdminList, useDebounced } from '../ui'

const TONES = { Criação: 'green', Alteração: 'gold', Exclusão: 'red' }

export default function AuditPage() {
  const [filters, setFilters] = useState({ search: '', action: '' })
  const debounced = useDebounced(filters.search)
  const params = useMemo(() => ({ ...filters, search: debounced }), [filters, debounced])
  const list = useAdminList('/audit/', params, { pageSize: 30 })
  const set = (key, value) => setFilters(current => ({ ...current, [key]: value }))
  return (
    <>
      <PageHeader title="Histórico administrativo" subtitle="Registro somente leitura das operações realizadas no painel e no Django Admin." />
      <Card>
        <div className="adm-filters">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="sr-only" htmlFor="au-search">Pesquisar</label><input id="au-search" placeholder="Pesquisar por item ou descrição" value={filters.search} onChange={e => set('search', e.target.value)} /></div>
          <select aria-label="Tipo de operação" value={filters.action} onChange={e => set('action', e.target.value)}><option value="">Todas as operações</option><option value="1">Criações</option><option value="2">Alterações</option><option value="3">Exclusões</option></select>
        </div>
        <ListState list={list} empty={<Empty title="Nenhum registro encontrado" />}>
          <div className="adm-table-wrap"><table className="adm-table">
            <thead><tr><th>Quando</th><th>Quem</th><th>Operação</th><th>Item</th><th>Detalhes</th></tr></thead>
            <tbody>{list.rows.map(entry => (
              <tr key={entry.id}>
                <td data-label="Quando">{fmtDateTime(entry.action_time)}</td><td data-label="Quem">{entry.user}</td>
                <td data-label="Operação"><Badge tone={TONES[entry.action] || 'neutral'}>{entry.action}</Badge></td>
                <td data-label="Item"><b>{entry.object_repr}</b><small>{entry.model}</small></td><td data-label="Detalhes">{entry.message || '—'}</td>
              </tr>))}</tbody>
          </table></div>
          <Pagination list={list} />
        </ListState>
      </Card>
    </>
  )
}
