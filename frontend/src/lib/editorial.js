/**
 * Composição editorial da Home (função pura, determinística; testada com `node --test`).
 * Sem repetir artigos entre os módulos: destaque → últimos publicados → carrossel (capas reais primeiro)
 * → complementares → Novos na biblioteca. "Mais lidos" é um ranking real (visualizações > 0) e só aparece com 3+ itens.
 * Nada é duplicado para completar módulos; com pouco conteúdo, os módulos encolhem ou somem.
 */
export const HOME_SIZES = { latest: 4, carousel: 5, complement: 4, recent: 3, mostRead: 3 }

export function composeHome({ featured, latest = [], mostRead = [] }, sizes = HOME_SIZES) {
  const used = new Set(featured ? [featured.slug] : [])
  const take = (n, pick = () => true) => {
    const out = []
    for (const article of latest) {
      if (out.length >= n) break
      if (!used.has(article.slug) && pick(article)) { out.push(article); used.add(article.slug) }
    }
    return out
  }
  const latestBox = take(sizes.latest)
  const covered = take(sizes.carousel, article => Boolean(article.cover_image?.url))
  const carousel = [...covered, ...take(sizes.carousel - covered.length)]
  const complement = take(sizes.complement)
  const recent = take(sizes.recent)
  const ranking = mostRead.length >= 3 ? mostRead.slice(0, sizes.mostRead) : []
  return { latest: latestBox, carousel, complement, recent, mostRead: ranking }
}

/** Lista lateral da leitura: recentes, sem o artigo aberto nem os já indicados em "Continue estudando". */
export const sidebarLatest = (latest = [], current, exclude = [], size = 4) => latest.filter(item => item.slug !== current && !exclude.includes(item.slug)).slice(0, size)
