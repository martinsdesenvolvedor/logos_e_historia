/**
 * Política de densidade publicitária compartilhada (funções puras, sem DOM; testadas com `node --test`).
 * Vale para todas as páginas e para os módulos futuros (enciclopédia, personagens, eventos, linha do tempo,
 * glossário, documentos, bibliografia, pesquisa): basta chamar planPage/layoutGrid/planInArticle com as posições da página.
 */
export const DENSITY = {
  // Limites por página e dispositivo para as posições do fluxo (faixas, grade, topo/fim do artigo); laterais e internas à parte.
  // Conservador em páginas curtas, mais flexível nas extensas. Ativa ≠ exibida: a posição ainda passa por estas regras.
  pages: {
    home: { desktop: 7, tablet: 5, mobile: 4 }, categories: { desktop: 3, tablet: 2, mobile: 2 }, themes: { desktop: 4, tablet: 3, mobile: 2 },
    library: { desktop: 5, tablet: 4, mobile: 3 }, saved: { desktop: 3, tablet: 2, mobile: 2 }, article: { desktop: 4, tablet: 3, mobile: 3 },
    default: { desktop: 4, tablet: 3, mobile: 2 },
  },
  itemsPerAd: 3, // listagens: no máximo 1 anúncio do fluxo para cada 3 itens exibidos (nunca mais publicidade que conteúdo)
  rails: { home: 3, themes: 3, library: 3, saved: 2, article: 3, categories: 2, default: 2 }, // laterais exibidas por página (só computador), moderadas e alternadas
  rail: { gap: 24, safe: 16, spacing: 24 }, // distância do conteúdo, margem de segurança e folga vertical entre regiões
  maxPerPage: { desktop: 6, tablet: 4, mobile: 3 }, // limite padrão (compatibilidade)
  gridGap: 1, // mínimo de fileiras completas entre dois anúncios da mesma grade
  inArticle: { tail: 60, minParagraphWords: 15, relax: 0.75 }, // limites por dispositivo vêm de AdSettings (painel), não do código
}

/** Mesmos pontos de quebra das grades do portal (3 → 2 → 1 colunas). */
export const deviceFor = width => (width <= 600 ? 'mobile' : width <= 1100 ? 'tablet' : 'desktop')
export const isRailKey = key => String(key).startsWith('global-') || String(key).includes('-rail-')
export const toList = ads => (Array.isArray(ads) ? ads : Object.values(ads || {})).filter(Boolean)

/** Dispositivo autorizado, largura mínima da tela e conteúdo mínimo (itens ou palavras). */
export function adAllowed(ad, { width, content }) {
  if (!ad) return false
  const device = deviceFor(width)
  if (ad[`show_${device}`] === false) return false
  if (ad.min_viewport && width < ad.min_viewport) return false
  if (content !== undefined && (ad.min_content || 0) > content) return false
  return true
}

const byPriority = (a, b) => (b.priority ?? 50) - (a.priority ?? 50) || String(a.key).localeCompare(String(b.key))

/**
 * Seleciona as posições do fluxo da página: autorizadas para o dispositivo, com conteúdo suficiente e,
 * acima do limite por página, as de maior prioridade. `content`: { chave: quantidade } (ausente = sem exigência).
 * Laterais globais e anúncios internos do artigo têm regras próprias e ficam fora desta contagem.
 */
export function planPage(ads, { width, content = {}, page, units, preview = false }) {
  const device = deviceFor(width)
  const limits = DENSITY.pages[page] || (page ? DENSITY.pages.default : DENSITY.maxPerPage)
  let cap = (limits[device] ?? limits)
  if (units !== undefined) cap = Math.min(cap, Math.floor(units / DENSITY.itemsPerAd))
  if (preview) cap = Infinity // pré-visualização administrativa: ignora só o limite de quantidade
  const chosen = toList(ads)
    .filter(ad => !isRailKey(ad.key) && ad.format !== 'in-article')
    .filter(ad => adAllowed(ad, { width, content: content[ad.key] }))
    .sort(byPriority)
    .slice(0, cap)
  return Object.fromEntries(chosen.map(ad => [ad.key, ad]))
}

/**
 * Distribui anúncios dentro de uma grade sem substituir nem ocultar itens:
 * - `cell` ocupa uma célula após o item `after`; `row` ocupa uma fileira inteira e só entra no fim de uma fileira completa;
 * - nunca dois anúncios seguidos e ao menos `cols * gridGap` itens entre dois anúncios;
 * - faixa nunca fecha a grade; célula só no fim se ocupar um espaço que já sobraria na última fileira;
 * - equilíbrio: células só entram se não criarem fileira isolada — cabem nos espaços livres naturais
 *   ou completam fileiras inteiras; caso contrário, as de menor prioridade são descartadas.
 * Retorna { índiceDoItem: [{ ad, kind }] } — o anúncio é renderizado logo após esse item.
 */
export function layoutGrid(count, slots, cols) {
  let active = slots.filter(slot => slot?.ad)
  const free = (cols - (count % cols)) % cols
  for (;;) {
    const out = placeGrid(count, active, cols)
    const cells = Object.values(out).flat().filter(slot => slot.kind === 'cell')
    if (!cells.length || cells.length <= free || (count + cells.length) % cols === 0) return out
    const weakest = [...cells].sort((a, b) => byPriority(a.ad, b.ad)).pop()
    active = active.filter(slot => slot !== weakest)
  }
}

function placeGrid(count, slots, cols) {
  const queue = [...slots].sort((a, b) => a.after - b.after || byPriority(a.ad, b.ad))
  const minGap = Math.max(1, cols) * DENSITY.gridGap
  const out = {}
  const pending = []
  let col = 0
  let lastAd = -Infinity
  for (let i = 0; i < count; i++) {
    col = (col + 1) % cols
    while (queue.length && queue[0].after <= i + 1) pending.push(queue.shift())
    const last = i === count - 1
    for (let p = 0; p < pending.length; p++) {
      const slot = pending[p]
      if (slot.kind === 'row' && (col !== 0 || last)) continue
      if (slot.kind === 'cell' && last && col === 0) continue // fecharia a grade abrindo uma fileira nova
      if (i - lastAd < minGap) continue
      ;(out[i] ||= []).push(slot)
      pending.splice(p, 1)
      lastAd = i
      if (slot.kind === 'cell') col = (col + 1) % cols
      break // um anúncio por ponto de inserção
    }
  }
  return out
}

/**
 * Laterais por região (função pura). `regions`: [{ top, left, right }] — `top` em px a partir do topo do bloco.
 * Cada lateral fica na sua região: entra só se couber inteira antes da região seguinte (ou do fim da página),
 * se a margem real comportar a largura e se a página tiver conteúdo suficiente; acima do limite, vale a prioridade.
 */
export function planRails(regions, ads, { width, margin, limit, page, content, preview = false }) {
  const byKey = Object.fromEntries(toList(ads).map(ad => [ad.key, ad]))
  const { gap, safe, spacing } = DENSITY.rail
  const sorted = regions.filter(region => region && Number.isFinite(region.top)).sort((a, b) => a.top - b.top)
  const placed = []
  // Alternância: uma margem por região (esquerda, direita, esquerda…), com a outra como reserva se a preferida não couber;
  // as duas margens juntas só em páginas de região única (ex.: Categorias). Nunca colunas publicitárias repetidas.
  const single = sorted.length === 1
  sorted.forEach((region, index) => {
    const end = index + 1 < sorted.length ? sorted[index + 1].top : limit
    const room = end - region.top - spacing
    const preferred = index % 2 === 0 ? ['left', 'right'] : ['right', 'left']
    for (const side of preferred) {
      const ad = byKey[region[side]]
      if (!ad || !adAllowed(ad, { width, content: typeof content === 'number' ? content : content?.[ad.key] })) continue
      const w = ad.width || 160
      if (margin < w + gap + safe || ad.min_height_desktop > room) continue
      placed.push({ ad, side, top: Math.round(region.top), order: index })
      if (!single && !preview) break
    }
  })
  const cap = preview ? Infinity : DENSITY.rails[page] ?? DENSITY.rails.default
  const keep = new Set([...placed].sort((a, b) => (b.ad.priority ?? 50) - (a.ad.priority ?? 50) || a.order - b.order).slice(0, cap).map(item => item.ad.key))
  return placed.filter(item => keep.has(item.ad.key))
}

/** Colunas reais das grades do portal por dispositivo. */
export const gridCols = (width, desktop = 3) => ({ desktop, tablet: 2, mobile: 1 })[deviceFor(width)]

const WORDS = /[\p{L}\p{N}]+/gu
export const countWords = text => (String(text || '').match(WORDS) || []).length

/** Máximo teórico de anúncios internos (limite, não obrigação): 0 abaixo do primeiro limiar; depois 1 a cada `gap` palavras, até `max`. */
export const inArticleLimit = (words, row) => (!row || !row.enabled || words < row.first ? 0 : Math.min(row.max, 1 + Math.floor((words - row.first) / row.gap)))

/**
 * Pontos seguros para anúncios internos do artigo (configuração `settings.inarticle[dispositivo]` vinda do painel).
 * `blocks`: filhos diretos do corpo, [{ tag, words, plain }] — plain = parágrafo comum (sem classe/atributos especiais);
 * words = 0 para blocos fora do texto editorial (referências finais).
 * Só entra depois de um parágrafo comum e completo; nunca depois de título (preserva título + 1º parágrafo),
 * nunca dentro ou logo após citações, versículos, tabelas, listas, imagens/legendas, notas ou componentes, nem em sequência.
 * Sem ponto adequado a quantidade diminui: o limite nunca é forçado. Retorna [{ ad, after }].
 */
export function planInArticle(blocks, ads, { width, settings }) {
  const cfg = DENSITY.inArticle
  const row = settings?.inarticle?.[deviceFor(width)]
  const total = blocks.reduce((sum, block) => sum + block.words, 0)
  const limit = inArticleLimit(total, row)
  const eligible = toList(ads).filter(ad => ad.format === 'in-article' && adAllowed(ad, { width })).slice(0, limit) // ordem do servidor (order, key)
  if (!eligible.length) return []
  const candidates = []
  let acc = 0
  blocks.forEach((block, index) => {
    acc += block.words
    const next = blocks[index + 1]
    if (block.tag === 'P' && block.plain && block.words >= cfg.minParagraphWords && next && total - acc >= cfg.tail && acc >= row.first) candidates.push({ index, acc })
  })
  const plan = []
  let lastAcc = -Infinity
  eligible.forEach((ad, n) => {
    const target = row.first + n * row.gap
    const free = c => !plan.some(p => p.after === c.index)
    const pick = candidates.find(c => c.acc >= target && c.acc - lastAcc >= row.gap * cfg.relax && free(c))
      || [...candidates].reverse().find(c => c.acc < target && c.acc - lastAcc >= row.gap * cfg.relax && c.acc > lastAcc && free(c))
    if (!pick) return
    plan.push({ ad, after: pick.index })
    lastAcc = pick.acc
  })
  return plan.sort((a, b) => a.after - b.after)
}
