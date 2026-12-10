import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { pageRange, pageWindow } from '../lib/pagination'

const fmt = value => new Intl.NumberFormat('pt-BR').format(value)

/** Paginação do site público: intervalo exibido, páginas numeradas, anterior/próxima e primeira/última. */
export function Pager({ page, count, pageSize, onPage, noun = ['artigo', 'artigos'], label = 'Paginação dos resultados' }) {
  if (!count) return null
  const { pages, from, to } = pageRange(page, pageSize, count)
  const go = target => () => { if (target !== page && target >= 1 && target <= pages) onPage(target) }
  return (
    <nav className="pager" aria-label={label}>
      <p className="pager-info" aria-live="polite">Exibindo <b>{fmt(from)}–{fmt(to)}</b> de <b>{fmt(count)}</b> {count === 1 ? noun[0] : noun[1]}</p>
      {pages > 1 && (
        <div className="pager-controls">
          {pages > 3 && <button type="button" className="pager-edge" onClick={go(1)} disabled={page <= 1} aria-label="Primeira página" title="Primeira página"><ChevronsLeft size={16} aria-hidden="true" /></button>}
          <button type="button" onClick={go(page - 1)} disabled={page <= 1} aria-label="Página anterior" title="Página anterior"><ChevronLeft size={16} aria-hidden="true" /><span className="pager-word">Anterior</span></button>
          <ol>
            {pageWindow(page, pages).map(item => typeof item === 'string'
              ? <li key={item} className="pager-gap" aria-hidden="true">…</li>
              : <li key={item}><button type="button" className={item === page ? 'is-current' : ''} aria-current={item === page ? 'page' : undefined} aria-label={`Página ${item}${item === page ? ', atual' : ''}`} onClick={go(item)}>{item}</button></li>)}
          </ol>
          <span className="pager-compact" aria-hidden="true">{page} / {pages}</span>
          <button type="button" onClick={go(page + 1)} disabled={page >= pages} aria-label="Próxima página" title="Próxima página"><span className="pager-word">Próxima</span><ChevronRight size={16} aria-hidden="true" /></button>
          {pages > 3 && <button type="button" className="pager-edge" onClick={go(pages)} disabled={page >= pages} aria-label="Última página" title="Última página"><ChevronsRight size={16} aria-hidden="true" /></button>}
        </div>
      )}
    </nav>
  )
}
