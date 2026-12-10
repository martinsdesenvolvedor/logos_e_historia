import { ChevronRight, House } from 'lucide-react'
import { Link } from 'react-router-dom'

/**
 * Breadcrumb padrão do site público.
 * items: [{ label, to? , current? }]. Com `to` é link; `current` marca a página atual (sem link, aria-current).
 * "Início" é acrescentado automaticamente.
 */
export function Breadcrumbs({ items, className = '' }) {
  const all = [{ label: 'Início', to: '/', home: true }, ...items]
  return (
    <nav className={`breadcrumbs ${className}`} aria-label="Navegação estrutural">
      <ol>
        {all.map((item, index) => (
          <li key={`${item.label}-${index}`}>
            {index > 0 && <ChevronRight className="crumb-sep" size={14} aria-hidden="true" />}
            {item.current
              ? <b aria-current="page" title={item.label}>{item.label}</b>
              : item.to
                ? <Link to={item.to}>{item.home && <House size={15} aria-hidden="true" />}{item.label}</Link>
                : <span className="crumb-text">{item.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}
