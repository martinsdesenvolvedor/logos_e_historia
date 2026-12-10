import { useEffect, useState } from 'react'

export function useScrollSpy(containerSelector, dependency) {
  const [headings, setHeadings] = useState([])
  const [activeId, setActiveId] = useState('')

  useEffect(() => {
    const elements = [...document.querySelectorAll(`${containerSelector} h2, ${containerSelector} h3`)]
    // Identificadores únicos e legíveis a partir do texto do título (sem colidir com outros ids da página).
    const used = new Set()
    const slug = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
    const items = elements.map((element, index) => {
      let base = element.dataset.tocId || slug(element.textContent || '') || `secao-${index + 1}`
      if (/^\d/.test(base)) base = `secao-${base}`
      let id = base; let n = 2
      while (used.has(id) || (document.getElementById(id) && document.getElementById(id) !== element)) id = `${base}-${n++}`
      used.add(id); element.dataset.tocId = base
      element.id = id
      return { id, text: element.textContent, level: element.tagName.toLowerCase() }
    })
    setHeadings(items)
    if (!elements.length) return undefined

    const observer = new IntersectionObserver(
      entries => entries.forEach(entry => entry.isIntersecting && setActiveId(entry.target.id)),
      { rootMargin: '-18% 0px -68% 0px' },
    )
    elements.forEach(element => observer.observe(element))
    return () => observer.disconnect()
  }, [containerSelector, dependency])

  return { headings, activeId }
}
