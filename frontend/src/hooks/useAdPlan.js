import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { deviceFor, planPage } from '../lib/adPolicy'

/** Largura útil da janela, atualizada no redimensionamento (um cálculo por quadro). */
export function useViewportWidth() {
  const read = () => (typeof document === 'undefined' ? 1280 : document.documentElement.clientWidth || window.innerWidth)
  const [width, setWidth] = useState(read)
  useEffect(() => {
    let frame = 0
    const onResize = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setWidth(read())) }
    window.addEventListener('resize', onResize)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', onResize) }
  }, [])
  return width
}

/**
 * Pré-visualização administrativa (?anuncios=todos, só com acesso ao painel): mostra todas as posições elegíveis,
 * ignorando apenas os limites de quantidade — dispositivo, margem real, conteúdo mínimo e grade equilibrada continuam valendo.
 * Cada reserva exibe seu identificador. Nada é salvo e nenhum anúncio real é carregado.
 */
export function useAdsPreview() {
  const { user } = useAuth()
  const { search } = useLocation()
  const preview = Boolean(user?.can_access_admin) && new URLSearchParams(search).get('anuncios') === 'todos'
  useEffect(() => { document.body.classList.toggle('ads-preview', preview) }, [preview])
  return preview
}

/** Posições do fluxo já filtradas pela política de densidade. `content`: { chave: quantidade }; `units`: itens exibidos. */
export function useAdPlan(ads, content = {}, { page, units } = {}) {
  const width = useViewportWidth()
  const preview = useAdsPreview()
  const key = JSON.stringify(content)
  const plan = useMemo(() => planPage(ads, { width, content, page, units, preview }), [ads, width, key, page, units, preview]) // eslint-disable-line react-hooks/exhaustive-deps
  return { plan, width, device: deviceFor(width), preview }
}
