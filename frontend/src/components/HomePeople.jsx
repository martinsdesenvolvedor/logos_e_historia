/**
 * Seção "Personagens históricos" da Home com os registros REAIS publicados (/api/people/).
 * Mesma composição do modelo homologado (fundo escuro, carrossel 4/2/1 com autoplay, cartão com retrato).
 * Sem personagens publicados (ou enquanto carrega / em erro), nada é renderizado: nenhum espaço vazio na Home.
 */
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useResource } from '../hooks/useResource'
import { CardCarousel, EditorialImage, Spotlight } from './EditorialModules'
import { eventsSpotlight } from '../lib/encyclopedia'
import { lifespan } from './PersonProfile'

export const HOME_PEOPLE_MAX = 12

export function usePublishedPeople() {
  const res = useResource(`/people/?page_size=${HOME_PEOPLE_MAX}`)
  return res.status === 'success' ? res.data?.results ?? [] : []
}

export function RealPersonCard({ person }) {
  return (
    <Link className="person-card is-real" to={person.url} aria-label={`Conhecer ${person.name}`}>
      <span className="person-media"><EditorialImage image={person.image} sizes="(max-width: 760px) 100vw, 300px" /></span>
      <span className="person-body"><h3>{person.name}</h3><small>{person.period?.name || lifespan(person)}</small><span className="mod-action">Conhecer personagem <ArrowRight size={14} aria-hidden="true" /></span></span>
    </Link>
  )
}

export function PeopleCarousel({ people }) {
  return <CardCarousel items={people} getKey={p => p.id} label="Personagens históricos" perView={{ desktop: 4, tablet: 2, mobile: 1 }} autoplay={7000} loop renderItem={p => <RealPersonCard person={p} />} />
}

/** Eventos históricos publicados (/api/events/) para o destaque homologado da Home (principal + dois laterais). */
export function usePublishedEvents() {
  const res = useResource('/events/?page_size=3')
  return res.status === 'success' ? res.data?.results ?? [] : []
}

/** Mesma composição do modelo homologado: subtítulo “Eventos históricos” + Spotlight escuro com lista lateral. */
export function EventsSpotlight({ events }) {
  const spot = eventsSpotlight(events)
  return spot ? <Spotlight main={spot.main} side={spot.side} sideStyle="list" /> : null
}

/**
 * Seção escura da Enciclopédia na Home (dados reais): personagens e eventos publicados.
 * Cada bloco aparece só quando há registros publicados; sem nenhum, nada é renderizado.
 */
export default function HomePeople({ people, events = [] }) {
  const hasPeople = people?.length > 0
  const hasEvents = events?.length > 0
  if (!hasPeople && !hasEvents) return null
  return (
    <section className="home-future home-dark home-people" aria-labelledby="home-people-title">
      <div className="shell section">
        {hasPeople ? <>
          <div className="section-head">
            <div><span className="eyebrow">ENCICLOPÉDIA</span><h2 id="home-people-title">Personagens históricos</h2><p className="section-desc">Vida, pensamento e legado de personagens que marcaram a História.</p></div>
            <Link className="mod-action" to="/personagens">Todos os personagens <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
          <PeopleCarousel people={people} />
          {hasEvents && <h3 className="ed-box-title fut-subtitle">Eventos históricos</h3>}
        </> : (
          <div className="section-head">
            <div><span className="eyebrow">ENCICLOPÉDIA</span><h2 id="home-people-title">Eventos históricos</h2><p className="section-desc">Acontecimentos, contextos e transformações da história.</p></div>
            <Link className="mod-action" to="/eventos">Todos os eventos <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        )}
        {hasEvents && <EventsSpotlight events={events} />}
      </div>
    </section>
  )
}
