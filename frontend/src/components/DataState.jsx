import { RefreshCw } from 'lucide-react'

export function LoadingBlock({ label = 'Carregando conteúdo…' }) {
  return <div className="page-skeleton" role="status" aria-busy="true"><span className="sr-only">{label}</span><span /><span /><span /></div>
}

export function ErrorBlock({ onRetry, title = 'Não foi possível carregar o conteúdo', children = 'O serviço está temporariamente indisponível. Verifique sua conexão e tente novamente em instantes.' }) {
  return (
    <div className="empty-state data-error" role="alert">
      <span aria-hidden="true">LH</span>
      <h2>{title}</h2>
      <p>{children}</p>
      {onRetry && <button type="button" className="button" onClick={onRetry}><RefreshCw size={16} aria-hidden="true" /> Tentar novamente</button>}
    </div>
  )
}
