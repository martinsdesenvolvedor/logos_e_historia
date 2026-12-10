import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, SearchCheck } from 'lucide-react'
import { api } from '../adminApi'
import { Badge, Card, ConfirmDialog, Failure, Loading, Notice, PageHeader, fmtDateTime, fmtNumber, useToast } from '../ui'

const STATUS = { ok: ['green', 'Índice coerente'], attention: ['red', 'Inconsistências encontradas'], pending: ['gold', 'Ainda não verificado'] }

function RunSummary({ run }) {
  if (!run) return <p className="adm-muted">Nenhuma execução registrada.</p>
  return (
    <dl className="adm-search-run">
      <div><dt>Operação</dt><dd>{run.mode_label}</dd></div>
      <div><dt>Quando</dt><dd>{fmtDateTime(run.finished_at || run.started_at)}</dd></div>
      <div><dt>Por</dt><dd>{run.user}</dd></div>
      <div><dt>Registros públicos</dt><dd>{fmtNumber(run.total)}</dd></div>
      <div><dt>Incluídos · atualizados · removidos</dt><dd>{fmtNumber(run.created)} · {fmtNumber(run.updated)} · {fmtNumber(run.removed)}</dd></div>
      <div><dt>Inconsistências</dt><dd>{fmtNumber(run.problems_count)}</dd></div>
    </dl>
  )
}

/** Diagnóstico da pesquisa integrada (somente administrador). Não registra nem exibe pesquisas de visitantes. */
export default function SearchIndexPage() {
  const toast = useToast()
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [busy, setBusy] = useState('')
  const [confirming, setConfirming] = useState(false)
  const load = useCallback(async () => {
    setState(current => ({ ...current, status: current.data ? 'success' : 'loading' }))
    try { setState({ status: 'success', data: await api.get('/search/'), error: null }) }
    catch (error) { setState({ status: 'error', data: null, error }) }
  }, [])
  useEffect(() => { load() }, [load])

  const run = async action => {
    setBusy(action)
    try {
      const data = await api.post('/search/', { action }, { confirmPublic: action === 'rebuild' })
      setState({ status: 'success', data, error: null })
      const last = data.last_run
      toast(action === 'rebuild' ? `Índice reconstruído: ${fmtNumber(last?.total)} registros públicos.` : `Verificação concluída: ${fmtNumber(last?.problems_count)} inconsistência(s).`)
    } catch (error) { toast(error.message || 'Não foi possível concluir a operação.', 'error') }
    finally { setBusy(''); setConfirming(false) }
  }

  if (state.status === 'loading') return <><PageHeader title="Pesquisa integrada" /><Loading /></>
  if (state.status === 'error') return <><PageHeader title="Pesquisa integrada" /><Failure error={state.error} onRetry={load} /></>
  const { data } = state
  const [tone, label] = STATUS[data.status] || STATUS.pending
  const problems = data.last_run?.problems || []
  return (
    <>
      <PageHeader title="Pesquisa integrada" subtitle="Diagnóstico do índice derivado da pesquisa pública. O índice é atualizado automaticamente a cada alteração; aqui é possível conferir e, se necessário, reconstruir."
        actions={<>
          <button className="adm-btn adm-btn-ghost" disabled={Boolean(busy)} onClick={() => run('check')}><SearchCheck size={16} aria-hidden="true" />{busy === 'check' ? 'Verificando…' : 'Verificar'}</button>
          <button className="adm-btn adm-btn-primary" disabled={Boolean(busy)} onClick={() => setConfirming(true)}><RefreshCw size={16} aria-hidden="true" />Reconstruir índice</button>
        </>} />
      <Notice>A pesquisa nunca exibe rascunhos, conteúdos despublicados, notas internas, arquivos privados nem textos com direitos pendentes: cada resultado é conferido com o registro original. As pesquisas dos visitantes não são registradas.</Notice>
      <div className="adm-search-grid">
        <Card title="Situação">
          <p><Badge tone={tone}>{label}</Badge></p>
          <p className="adm-search-total"><b>{fmtNumber(data.total)}</b> registros públicos indexados</p>
          <p className="adm-muted">Última reconstrução: {data.last_rebuild ? fmtDateTime(data.last_rebuild.finished_at || data.last_rebuild.started_at) : 'nenhuma registrada'}</p>
        </Card>
        <Card title="Registros por módulo">
          <ul className="adm-search-kinds">
            {Object.entries(data.by_kind).map(([kind, count]) => <li key={kind}><span>{data.labels[kind] || kind}</span><b>{fmtNumber(count)}</b></li>)}
          </ul>
        </Card>
      </div>
      <Card title="Última execução">
        <RunSummary run={data.last_run} />
        {problems.length > 0 && <>
          <h3 className="adm-search-sub">{data.last_run.mode === 'check' ? 'Inconsistências encontradas (use “Reconstruir índice” para corrigir)' : 'Itens corrigidos nesta reconstrução'}</h3>
          <ul className="adm-search-problems">{problems.map((problem, index) => <li key={index}>{typeof problem === 'string' ? problem : `${data.labels[problem.kind] || problem.kind} nº ${problem.id}: ${problem.problem}`}</li>)}</ul>
          {data.last_run.problems_count > problems.length && <p className="adm-muted">… e mais {fmtNumber(data.last_run.problems_count - problems.length)}.</p>}
        </>}
      </Card>
      {confirming && <ConfirmDialog title="Reconstruir o índice de pesquisa?" confirmLabel="Reconstruir" busy={busy === 'rebuild'} onCancel={() => setConfirming(false)} onConfirm={() => run('rebuild')}>
        <p>O índice será recalculado a partir dos conteúdos públicos atuais. Nenhum conteúdo é alterado; a pesquisa pública continua disponível durante a operação.</p>
        <p>A operação fica registrada no histórico administrativo.</p>
      </ConfirmDialog>}
    </>
  )
}
