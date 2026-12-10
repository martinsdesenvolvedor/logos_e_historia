/**
 * Seção "Linha do tempo" da Home com os marcos REAIS publicados (/api/timeline/scale/).
 * Mesma composição homologada (cartão com a imagem panorâmica do esboço, períodos e chamada); sem marcos publicados,
 * nada é renderizado. Os períodos vêm dos períodos históricos cadastrados; sem eles, dos séculos com marcos.
 */
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useResource } from '../hooks/useResource'
import { centuryLabel } from '../lib/timeline'
import { EditorialImage } from './EditorialModules'
import panorama from '../assets/timeline/linha-do-tempo-home.webp'

export const TIMELINE_HOME_IMAGE = { url: panorama, srcset: '', alt: 'Arcos de construção antiga ao pôr do sol (ilustração)', width: 600, height: 417 }

export function useTimelineSummary() {
  const res = useResource('/timeline/scale/')
  return res.status === 'success' ? res.data : null
}

/** Períodos reais para o cartão: até quatro, cada um levando à cronologia filtrada. */
export function timelinePeriods(summary) {
  if (!summary?.total) return []
  const marks = n => `${n} ${n === 1 ? 'marco' : 'marcos'}`
  if (summary.periods?.length) return summary.periods.slice(0, 4).map(p => ({ name: p.name, text: marks(p.count), to: `/linha-do-tempo?periodo=${p.slug}` }))
  return (summary.centuries || []).slice(0, 4).map(c => ({ name: centuryLabel(c.century), text: marks(c.count), to: `/linha-do-tempo?seculo=${c.century}` }))
}

export function TimelineHomeCard({ image, periods }) {
  return (
    <div className="timeline-card">
      <span className="timeline-media"><EditorialImage image={image} sizes="(max-width: 1100px) 100vw, 560px" /></span>
      <div className="timeline-body">
        <small>Uma jornada pela história</small>
        <h3>Da Antiguidade à modernidade</h3>
        <ol className="timeline-periods">{periods.map(period => <li key={period.name}>{period.to ? <Link to={period.to}><b>{period.name}</b><span>{period.text}</span></Link> : <><b>{period.name}</b><span>{period.text}</span></>}</li>)}</ol>
        <Link className="button button-arrow" to="/linha-do-tempo">Explorar cronologia <ArrowRight aria-hidden="true" /></Link>
      </div>
    </div>
  )
}

export default function HomeTimeline({ summary }) {
  const periods = timelinePeriods(summary)
  if (!periods.length) return null
  return (
    <section className="home-future home-light home-timeline" aria-labelledby="home-timeline-title">
      <div className="shell section">
        <div className="section-head">
          <div><span className="eyebrow">A HISTÓRIA EM PERSPECTIVA</span><h2 id="home-timeline-title">Linha do tempo</h2><p className="section-desc">Explore acontecimentos, períodos e transformações em uma jornada cronológica.</p></div>
          <Link className="mod-action" to="/linha-do-tempo">Abrir linha do tempo <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        <TimelineHomeCard image={TIMELINE_HOME_IMAGE} periods={periods} />
      </div>
    </section>
  )
}
