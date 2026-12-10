/**
 * Seção "Documentos históricos" da Home com os documentos REAIS publicados (/api/documents/index/ + /api/documents/?page_size=3).
 * Mesma composição homologada do modelo (destaque com imagem + lista lateral); sem documentos publicados, nada é renderizado.
 */
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useResource } from '../hooks/useResource'
import { Spotlight } from './EditorialModules'

export function usePublishedDocuments() {
  const index = useResource('/documents/index/')
  const list = useResource(index.data?.total ? '/documents/?page_size=3' : null)
  if (!index.data?.total) return null
  const docs = list.data?.results ?? []
  const main = index.data.featured || docs[0]
  if (!main) return null
  return { main, side: docs.filter(d => d.id !== main.id).slice(0, 2) }
}

const sub = d => [d.type?.name, d.range].filter(Boolean).join(' · ')

/** Converte os documentos reais para o formato do Spotlight homologado (reutilizado pelo modelo do ensaio). */
export function documentsSpotlight({ main, side }) {
  return {
    main: { kicker: 'Fonte em destaque', title: main.title, text: main.summary || sub(main), cta: 'Consultar documento', to: main.url, image: main.image },
    side: side.map(d => ({ title: d.title, text: sub(d), cta: 'Consultar fonte', to: d.url, image: d.image })),
  }
}

export default function HomeDocuments({ data }) {
  if (!data) return null
  const spot = documentsSpotlight(data)
  return (
    <section className="home-future home-dark home-documents" aria-labelledby="home-documents-title">
      <div className="shell section">
        <div className="section-head">
          <div><span className="eyebrow">FONTES PRIMÁRIAS</span><h2 id="home-documents-title">Documentos históricos</h2><p className="section-desc">Explore textos e testemunhos preservados ao longo dos séculos.</p></div>
          <Link className="mod-action" to="/documentos">Todos os documentos <ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        <Spotlight main={spot.main} side={spot.side} />
      </div>
    </section>
  )
}
