/**
 * Seção "Glossário" da Home com os conceitos REAIS publicados (/api/glossary/index/ + /api/glossary/?page_size=4).
 * Mesma composição homologada do modelo (conceito em destaque + lista lateral); sem conceitos publicados, nada é renderizado.
 */
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useResource } from '../hooks/useResource'
import { ModuleAction } from './EditorialModules'

export function usePublishedGlossary() {
  const index = useResource('/glossary/index/')
  const list = useResource(index.data?.total ? '/glossary/?page_size=4' : null)
  if (!index.data?.total) return null
  const terms = list.data?.results ?? []
  const main = index.data.featured || terms[0]
  if (!main) return null
  return { main, side: terms.filter(t => t.id !== main.id).slice(0, 3) }
}

/** Bloco do glossário (destaque + lista), reutilizado pela Home pública e pelo modelo do ensaio. */
export function GlossaryHomeBlock({ main, side }) {
  return (
    <div className="glossary">
      <article className="glossary-main"><small>Conceito em destaque</small><h3>{main.term}</h3><p>{main.summary}</p><ModuleAction to={main.url}>Consultar conceito</ModuleAction></article>
      <ul className="glossary-side">{side.map(item => <li key={item.id}><Link to={item.url}><b>{item.term}</b><span>{item.summary}</span></Link></li>)}</ul>
    </div>
  )
}

export default function HomeGlossary({ data }) {
  if (!data) return null
  return (
    <section className="home-future home-light home-glossary" aria-labelledby="home-glossary-title">
      <div className="shell section">
        <div className="section-head">
          <div><span className="eyebrow">CONCEITOS ESSENCIAIS</span><h2 id="home-glossary-title">Glossário teológico e histórico</h2><p className="section-desc">Definições, contexto e fontes para aprofundar os estudos.</p></div>
          <Link className="mod-action" to="/glossario">Abrir glossário <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        <GlossaryHomeBlock {...data} />
      </div>
    </section>
  )
}
