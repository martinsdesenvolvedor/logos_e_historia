import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Modelo demonstrativo dos Personagens históricos: só existe no build do ensaio (VITE_HOME_DEMO=1), como na Home.
 * No build operacional o ramo é eliminado e nem os dados nem os retratos do modelo entram no pacote.
 * ?visualizacao=real mostra somente os dados reais publicados.
 */
const DEMO = import.meta.env.VITE_HOME_DEMO === '1'
const peopleLoader = DEMO ? () => import('../demo/peopleModel') : null
const eventsLoader = DEMO ? () => import('../demo/eventsModel') : null
const timelineLoader = DEMO ? () => import('../demo/timelineModel') : null
const glossaryLoader = DEMO ? () => import('../demo/glossaryModel') : null
const documentsLoader = DEMO ? () => import('../demo/documentsModel') : null

export const usePeopleDemo = () => useDemoModule(peopleLoader)
/** Eventos históricos (Etapa B): mesmo mecanismo, modelo das páginas 3–4 do PDF. */
export const useEventsDemo = () => useDemoModule(eventsLoader)
/** Linha do tempo (Etapa C): os mesmos eventos e personagens do modelo, página 5 do PDF. */
export const useTimelineDemo = () => useDemoModule(timelineLoader)
/** Glossário (Etapa D): termos e imagens do esboço, páginas 6–7 do PDF. */
export const useGlossaryDemo = () => useDemoModule(glossaryLoader)
/** Documentos históricos (Etapa E): fichas-modelo e imagens do esboço, páginas 8–9 do PDF. */
export const useDocumentsDemo = () => useDemoModule(documentsLoader)

function useDemoModule(loader) {
  const { search } = useLocation()
  const allowed = Boolean(loader)
  const enabled = allowed && new URLSearchParams(search).get('visualizacao') !== 'real'
  const [mod, setMod] = useState(null)
  useEffect(() => {
    if (!enabled || mod) return undefined
    let active = true
    loader().then(value => { if (active) setMod(value) }, () => {})
    return () => { active = false }
  }, [enabled, mod])
  return { allowed, enabled, mod: enabled ? mod : null, pending: enabled && !mod }
}
