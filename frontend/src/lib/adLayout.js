/**
 * Composição de blocos publicitários (funções puras, testadas com `node --test`).
 * O servidor entrega as peças do bloco; o navegador decide quantas CABEM no contêiner real (não na janela), sem comprimir nem cortar.
 */
export const BLOCK_GAP = 16

/** Maior quantidade (≥ 1, ≤ widths.length) de peças que cabem lado a lado na largura do contêiner, na ordem do servidor. */
export function fitCount(widths, container, gap = BLOCK_GAP) {
  if (!widths.length) return 0
  let used = 0
  let count = 0
  for (const width of widths) {
    const next = used + (count ? gap : 0) + width
    if (count && next > container) break
    used = next
    count += 1
  }
  return count
}

/**
 * Orçamento de anúncios individuais por artigo. `counts`: peças desejadas de cada bloco, em ordem; `budget`: máximo de peças.
 * Primeiro garante 1 peça por bloco (na ordem, enquanto houver orçamento); depois distribui as extras, também na ordem.
 * Nunca ultrapassa o orçamento, de modo que blocos duplos ou triplos não multiplicam o limite configurado.
 */
export function allocateBudget(counts, budget) {
  const out = counts.map(() => 0)
  let left = Math.max(0, budget)
  counts.forEach((wanted, i) => { if (wanted > 0 && left > 0) { out[i] = 1; left -= 1 } })
  counts.forEach((wanted, i) => { const extra = Math.min(Math.max(0, wanted - out[i]), left); if (out[i] && extra) { out[i] += extra; left -= extra } })
  return out
}

/** Orçamento individual do dispositivo: `max_ads` configurado ou, se ausente, o máximo de blocos (padrão conservador). */
export const individualBudget = row => (!row || !row.enabled ? 0 : row.max_ads || row.max)

/** Largura nominal da peça no dispositivo (a imagem entregue para ele). */
export const nominalWidth = (creative, device) => (creative?.sources?.[device] || creative?.sources?.desktop)?.width || 0

/**
 * Aplica o orçamento de anúncios individuais aos blocos do corpo do artigo. `plan`: [{ ad, after }] (planInArticle);
 * `container`: largura real do corpo do texto. Retorna os blocos mantidos, cada um com `count` (peças a exibir; espaço reservado conta 1).
 */
export function allocateInArticle(plan, { device, container, row }) {
  const wanted = plan.map(({ ad }) => (ad.creatives?.length ? fitCount(ad.creatives.map(creative => nominalWidth(creative, device)), container) : 1))
  const counts = allocateBudget(wanted, individualBudget(row))
  return plan.map((item, index) => ({ ...item, count: counts[index] })).filter(item => item.count > 0)
}
