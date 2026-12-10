/**
 * Módulos futuros da Home (páginas 6–8 do PDF) — SOMENTE na pré-visualização do modelo (ensaio, administradores).
 * Composição pronta para receber os dados reais da Enciclopédia, Linha do tempo, Glossário, Documentos e Bibliografia;
 * enquanto os módulos não existem, as ações aparecem como "Em breve" (sem links quebrados).
 */
import { CardCarousel, EditorialImage, ModuleAction, Spotlight } from '../components/EditorialModules'
import { BookCarousel } from '../components/HomeBooks'
import { EventsSpotlight, PeopleCarousel } from '../components/HomePeople'
import { documentsSpotlight } from '../components/HomeDocuments'
import { TimelineHomeCard, timelinePeriods } from '../components/HomeTimeline'
import { GlossaryHomeBlock } from '../components/HomeGlossary'

function FutureHeading({ eyebrow, title, text, action, to }) {
  return (
    <div className="section-head">
      <div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2>{text && <p className="section-desc">{text}</p>}</div>
      {action && <ModuleAction to={to}>{action}</ModuleAction>}
    </div>
  )
}
const SubTitle = ({ children }) => <h3 className="ed-box-title fut-subtitle">{children}</h3>
const Note = ({ children }) => <p className="fut-note">Módulo futuro (páginas próprias ainda não implantadas) · {children}</p>

function PersonCard({ person }) {
  return (
    <article className="person-card">
      <span className="person-media"><EditorialImage image={person.image} sizes="(max-width: 760px) 100vw, 300px" /></span>
      <span className="person-body"><h3>{person.name}</h3><small>{person.context}</small><ModuleAction to={person.to}>Conhecer personagem</ModuleAction></span>
    </article>
  )
}

function BookCard({ book }) {
  return (
    <article className="book-card">
      <span className="book-media"><EditorialImage image={book.image} sizes="100px" /></span>
      <span className="book-body"><h3>{book.title}</h3><small>{book.area}</small><ModuleAction>Ver obra</ModuleAction></span>
    </article>
  )
}

export default function HomeFutureModules({ data, realBooks = [], realPeople = [], realEvents = [], realTimeline = null, realGlossary = null, realDocuments = null }) {
  const { people, events, timeline, glossary, documents, books } = data
  return (
    <>
      <section className="home-future home-dark" aria-label="Enciclopédia (módulo futuro)">
        <div className="shell section">
          {/* Personagens: módulo implantado. Com registros publicados, mostra os reais; sem eles, o modelo (ensaio) leva à listagem demonstrativa. */}
          <div className="section-head">
            <div><span className="eyebrow">ENCICLOPÉDIA</span><h2>Personagens históricos</h2><p className="section-desc">Vida, pensamento e legado de personagens que marcaram a História.</p></div>
            <ModuleAction to="/personagens">Todos os personagens</ModuleAction>
          </div>
          {realPeople.length > 0
            ? <PeopleCarousel people={realPeople} />
            : <CardCarousel items={people} getKey={item => item.name} label="Personagens históricos" perView={{ desktop: 4, tablet: 2, mobile: 1 }} autoplay={7000} loop renderItem={person => <PersonCard person={person} />} />}
          <SubTitle>Eventos históricos</SubTitle>
          {/* Eventos: módulo implantado (Etapa B). Com eventos publicados, mostra os reais na mesma composição; sem eles, o modelo leva às páginas demonstrativas. */}
          {realEvents.length > 0 ? <EventsSpotlight events={realEvents} /> : <Spotlight main={events.main} side={events.side} sideStyle="list" />}
          <Note>retratos e conteúdos são exemplos de composição; serão publicados apenas com o módulo e dados verificados.</Note>
        </div>
      </section>

      <section className="home-future home-light" aria-label="Linha do tempo e Glossário (módulos futuros)">
        <div className="shell section">
          <FutureHeading eyebrow="A HISTÓRIA EM PERSPECTIVA" title="Linha do tempo" text="Explore acontecimentos, períodos e transformações em uma jornada cronológica." action="Abrir linha do tempo" to="/linha-do-tempo" />
          {/* Linha do tempo: módulo implantado (Etapa C). Com marcos publicados, os períodos reais; sem eles, os do modelo, ligados à cronologia demonstrativa. Mesma imagem e composição. */}
          <TimelineHomeCard image={timeline.image} periods={timelinePeriods(realTimeline).length ? timelinePeriods(realTimeline) : timeline.periods} />
          <SubTitle>Glossário teológico e histórico</SubTitle>
          {/* Glossário: módulo implantado (Etapa D). Com conceitos publicados, os reais; sem eles, os do modelo, ligados às páginas demonstrativas. Mesma composição. */}
          <GlossaryHomeBlock {...(realGlossary || { main: { ...glossary.main, summary: glossary.main.text, url: `/glossario/${glossary.main.slug}` }, side: glossary.side.map((item, i) => ({ id: i, term: item.term, summary: item.text, url: `/glossario/${item.slug}` })) })} />
          <Note>definições e períodos são demonstrativos; datas e conteúdo virão de fontes verificadas.</Note>
        </div>
      </section>

      <section className="home-future home-dark" aria-label="Documentos históricos e Bibliografia (módulos futuros)">
        <div className="shell section">
          <FutureHeading eyebrow="FONTES PRIMÁRIAS" title="Documentos históricos" text="Explore textos e testemunhos preservados ao longo dos séculos." action="Todos os documentos" to="/documentos" />
          {/* Documentos: módulo implantado (Etapa E). Com documentos publicados, os reais; sem eles, os do modelo, ligados às fichas demonstrativas. Mesma composição. */}
          <Spotlight {...(realDocuments ? documentsSpotlight(realDocuments) : documents)} />
          <SubTitle>Bibliografia recomendada</SubTitle>
          {/* Livros reais cadastrados (quando houver); sem eles, as obras ilustrativas do modelo, só no ensaio. */}
          {realBooks.length > 0 ? <BookCarousel books={realBooks} /> : <CardCarousel items={books} getKey={item => item.title} label="Bibliografia recomendada" perView={{ desktop: 4, tablet: 2, mobile: 1 }} autoplay={7000} loop renderItem={book => <BookCard book={book} />} />}
          {!realBooks.length && <Note>obras e capas são ilustrativas (não são capas de obras publicadas); direitos, fontes e metadados serão validados.</Note>}
        </div>
      </section>
    </>
  )
}
