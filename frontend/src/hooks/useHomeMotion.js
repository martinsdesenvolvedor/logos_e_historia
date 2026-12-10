import { useEffect } from 'react'

/**
 * Animações de entrada da Home ao rolar: os blocos surgem em cascata (opacidade, deslocamento e foco), títulos traçam o
 * filete dourado e imagens "assentam" com um leve zoom. Só CSS + IntersectionObserver (sem dependência nova).
 *
 * Segurança visual: só esconde o que ainda está ABAIXO da dobra no momento da varredura; o que já está na tela nunca some.
 * Itens montados depois (ex.: rotação dos carrosséis) não são marcados. Elementos já animados pelo framer-motion
 * (estilo inline) são ignorados. Com prefers-reduced-motion ou sem IntersectionObserver, nada é aplicado.
 */
const SELECTOR = [
  '.section-head:not(.ed-head *)', '.ed-head', '.ed-complement > .ed-box-title', '.ed-strip', '.ed-side > *',
  '.cat-grid > *', '.lib-shortcuts > .ed-box-title', '.shortcut-grid > *',
  '.cc', '.theme-ads > *', '.home-more',
  '.home-discover .ed-box-title', '.home-discover li',
  '.fut-subtitle', '.spot', '.timeline-card', '.timeline-periods li', '.glossary-main', '.glossary-side li', '.fut-note',
].join(',')
// Intensidade: 'intense' (em teste) ou 'moderate' (versão anterior aprovada como base). Para voltar, troque aqui.
export const MOTION_LEVEL = 'intense'
const TILT = '.acard,.tcard,.person-card,.shortcut-card,.book-card,.cat-card'
const SKIP = '.acard,.feature-card,.tcard,.author,.newsletter,.model-pill'

export function useHomeMotion(rootRef) {
  useEffect(() => {
    const root = rootRef.current
    if (!root || typeof IntersectionObserver === 'undefined' || typeof MutationObserver === 'undefined') return undefined
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    root.dataset.motion = MOTION_LEVEL === 'intense' ? 'intense' : 'on' // atributo próprio: o React reescreve className do <main>
    // Nível intenso, só com mouse: inclinação 3D dos cards acompanhando o cursor (via `rotate`, sem brigar com `transform`).
    const canTilt = MOTION_LEVEL === 'intense' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches
    let tilted = null
    const resetTilt = el => { if (el) { el.style.removeProperty('rotate'); el.style.removeProperty('--mx'); el.style.removeProperty('--my'); el.classList.remove('is-tilting') } }
    const onMove = event => {
      const card = event.target.closest?.(TILT)
      if (card !== tilted) { resetTilt(tilted); tilted = card }
      if (!card) return
      const rect = card.getBoundingClientRect()
      const dx = (event.clientX - rect.left) / rect.width - 0.5
      const dy = (event.clientY - rect.top) / rect.height - 0.5
      const angle = Math.min(9, Math.hypot(dx, dy) * 14)
      card.classList.add('is-tilting')
      card.style.rotate = `${(-dy).toFixed(3)} ${dx.toFixed(3)} 0 ${angle.toFixed(2)}deg`
      card.style.setProperty('--mx', `${((dx + 0.5) * 100).toFixed(1)}%`)
      card.style.setProperty('--my', `${((dy + 0.5) * 100).toFixed(1)}%`)
    }
    const onLeave = () => { resetTilt(tilted); tilted = null }
    if (canTilt) { root.addEventListener('pointermove', onMove, { passive: true }); root.addEventListener('pointerleave', onLeave) }
    const timers = new Set()
    const io = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const target = entry.target
        // Fora da tela por já ter passado (acima): aparece sem esperar; abaixo: aguarda a rolagem.
        if (!entry.isIntersecting && entry.boundingClientRect.top > 0) continue
        target.dataset.anim = 'in'
        io.unobserve(target)
        // Depois da entrada, "done": encerra as animações de chegada (ex.: itens do carrossel não repetem ao girar).
        timers.add(setTimeout(() => { if (target.dataset.anim === 'in') target.dataset.anim = 'done' }, 2900))
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 })
    const scan = () => {
      const fold = window.innerHeight * 0.94
      root.querySelectorAll(SELECTOR).forEach(el => {
        if (el.dataset.anim || el.matches(SKIP) || el.style.opacity !== '' && !el.matches('.cat-card') || el.closest('.cc-track')) return
        const rect = el.getBoundingClientRect()
        if (!rect.height) return // ainda sem layout: fica visível e é reavaliado na próxima mutação
        if (rect.top < fold) { el.dataset.anim = 'skip'; return } // já visível (ou acima): não esconder
        const index = Array.prototype.indexOf.call(el.parentElement?.children || [], el)
        el.style.setProperty('--anim-i', Math.max(0, Math.min(index, 6)))
        el.dataset.anim = 'pending'
        io.observe(el)
      })
    }
    scan()
    let timer = 0
    const mo = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(scan, 80) })
    mo.observe(root, { childList: true, subtree: true })
    return () => {
      clearTimeout(timer)
      timers.forEach(clearTimeout)
      mo.disconnect()
      io.disconnect()
      delete root.dataset.motion
      if (canTilt) { root.removeEventListener('pointermove', onMove); root.removeEventListener('pointerleave', onLeave); resetTilt(tilted) }
      root.querySelectorAll('[data-anim]').forEach(el => { delete el.dataset.anim })
    }
  }, [rootRef])
}
