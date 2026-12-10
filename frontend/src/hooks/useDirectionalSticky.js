import { useEffect } from 'react'

/** Deslocamento da coluna: acompanha a rolagem (sentido contrário ao do scroll) entre os dois limites e fica parada nas pontas. */
export const nextTop = (top, delta, min, max) => Math.min(max, Math.max(min, top - delta))

/** Limites da propriedade `top` do elemento fixo: encostado abaixo do cabeçalho (max) ou com a base visível (min, negativo se a coluna for mais alta que a tela). */
export function stickyBounds({ navHeight, viewport, height, gap = 24 }) {
  const max = navHeight + gap
  const min = Math.min(max, viewport - height - gap)
  return { min, max }
}

export const MIN_WIDTH = 1024 // abaixo disto (celular e tablet estreito) a coluna segue o fluxo normal da página

/**
 * "Directional sticky sidebar": a coluna usa `position: sticky` (rolagem nativa, sem tremulação quando parada nas pontas) e só o valor de `top`
 * é ajustado enquanto ela se desloca. Rolando para baixo ela acompanha o texto até a base ficar visível e então fica; rolando para cima
 * acompanha até o topo ficar visível e então fica. No fim do artigo o próprio sticky a libera no limite do contêiner.
 * Sem listeners pesados: um único evento de rolagem (passivo) por quadro e escrita no DOM só quando o valor muda.
 */
export function useDirectionalSticky(ref, enabled = true) {
  useEffect(() => {
    const el = ref.current
    if (!el || !enabled || typeof window === 'undefined') return undefined
    const query = window.matchMedia(`(min-width:${MIN_WIDTH}px)`)
    let bounds = { min: 0, max: 0 }
    let top = null
    let lastY = window.scrollY
    let frame = 0
    const write = value => { if (value !== top) { top = value; el.style.top = `${Math.round(value * 10) / 10}px` } }
    const measure = () => {
      if (!query.matches) { el.style.removeProperty('top'); top = null; return false }
      const header = document.querySelector('header.site-header')
      bounds = stickyBounds({ navHeight: header ? header.getBoundingClientRect().height : 78, viewport: window.innerHeight, height: el.offsetHeight })
      write(Math.min(bounds.max, Math.max(bounds.min, top ?? bounds.max)))
      return true
    }
    const tick = () => {
      frame = 0
      const y = window.scrollY
      const delta = y - lastY
      lastY = y
      if (delta && query.matches && top !== null) write(nextTop(top, delta, bounds.min, bounds.max))
    }
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(tick) }
    const onResize = () => { lastY = window.scrollY; measure() }
    measure()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize) // texto maior, imagens, índice aberto, conteúdo lateral variável
    observer?.observe(el)
    query.addEventListener?.('change', onResize)
    return () => {
      window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onResize); query.removeEventListener?.('change', onResize)
      observer?.disconnect(); if (frame) window.cancelAnimationFrame(frame); el.style.removeProperty('top')
    }
  }, [ref, enabled])
}
