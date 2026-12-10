import { Breadcrumbs } from './Breadcrumbs'

/** Cabeçalho editorial padrão (mesma marcação de Artigos, Personagens e Eventos). */
export function PageIntro({ eyebrow, title, lead, crumbs }) {
  return (
    <header className="page-intro taxonomy-intro">
      <Breadcrumbs items={crumbs || [{ label: title, current: true }]} />
      <span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p className="lead">{lead}</p><i className="taxonomy-rule" aria-hidden="true" />
    </header>
  )
}
