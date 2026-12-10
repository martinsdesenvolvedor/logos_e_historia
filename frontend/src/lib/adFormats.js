/**
 * Formatos, dimensões e vocabulário da publicidade no painel (funções puras, testadas com `node --test`).
 * Espelha as regras do servidor (articles/ad_rules.py, admin_api/views.py): o servidor continua sendo a autoridade.
 */
export const DEVICE_LABEL = { desktop: 'Computador', tablet: 'Tablet', mobile: 'Celular' }

// [identificador, nome, descrição em português]. Os identificadores são os mesmos do banco e das APIs.
export const FORMATS = [
  ['120x240', '120 × 240', 'lateral curta, para margens estreitas'],
  ['970x90', '970 × 90', 'faixa larga horizontal (variação do Leaderboard)'],
  ['970x250', '970 × 250', 'Billboard — banner de grande destaque'],
  ['728x90', '728 × 90', 'Leaderboard — faixa horizontal'],
  ['160x600', '160 × 600', 'Wide Skyscraper — coluna vertical estreita'],
  ['300x600', '300 × 600', 'Half Page — meia página vertical'],
  ['300x250', '300 × 250', 'Medium Rectangle — retângulo médio'],
  ['336x280', '336 × 280', 'Large Rectangle — retângulo grande'],
  ['320x50', '320 × 50', 'Mobile Banner — faixa para celular'],
  ['320x100', '320 × 100', 'Large Mobile Banner — faixa grande para celular'],
  ['responsive', 'Responsivo', 'adapta-se ao espaço disponível'],
  ['in-feed', 'In-feed', 'anúncio entre cards de uma listagem'],
  ['in-article', 'In-article', 'anúncio no corpo do artigo'],
  ['custom', 'Personalizado', 'publicidade direta, fora dos padrões de mercado (dimensões livres)'],
]
export const formatName = id => (FORMATS.find(([key]) => key === id) || [id, id])[1]
export const formatDescription = id => (FORMATS.find(([key]) => key === id) || [])[2] || ''
export const formatLabel = id => { const found = FORMATS.find(([key]) => key === id); return found ? `${found[1]} · ${found[2]}` : id }

export const VERTICAL_FORMATS = ['120x240', '160x600', '300x600']
export const RAIL_FORMATS = ['120x240', '160x600', '300x250', '300x600', 'responsive', 'custom']
export const COMPOSABLE_FORMATS = ['in-article', 'responsive', '300x250', '336x280', '320x50', '320x100', '728x90']
export const MAX_COLUMNS = { desktop: 3, tablet: 3, mobile: 2 }
export const COMPOSITION_MODES = [['single', 'Única'], ['double', 'Dupla'], ['triple', 'Tripla'], ['auto', 'Variável automática']]

export const standardSize = format => {
  const match = /^(\d+)x(\d+)$/.exec(format || '')
  return match ? { w: Number(match[1]), h: Number(match[2]) } : null
}
export const isRailKey = key => String(key).startsWith('global-') || String(key).includes('-rail-')

/**
 * Dimensões coerentes para um formato padronizado, por dispositivo (nominal = tamanho da peça; reservada = espaço fixo na página).
 * Formatos estreitos (≤ 336 px) mantêm a mesma altura em todos os dispositivos; faixas largas se adaptam à largura da tela e reservam
 * altura proporcional (celular: versão 320 × 100 ou 300 × 250). Formatos livres não alteram as alturas já configuradas.
 * Retorna só os campos a atualizar; `null` em largura/altura de tablet significa "vazio".
 */
export function presetForFormat(format, { rail = false, current = {} } = {}) {
  const size = standardSize(format)
  const label = size ? `${size.w} × ${size.h}` : formatName(format)
  if (size) {
    const narrow = size.w <= 336
    const mobile = narrow ? size.h : size.h <= 90 ? 100 : 250
    return {
      width: narrow || rail ? size.w : null,
      min_height_desktop: size.h,
      min_height_tablet: rail ? null : size.h,
      min_height_mobile: rail ? current.min_height_mobile ?? size.h : mobile,
      desktop_size: label,
      mobile_size: narrow ? label : 'Adaptável',
    }
  }
  if (format === 'in-article' || format === 'in-feed') return { width: null, min_height_desktop: current.min_height_desktop || 250, min_height_tablet: current.min_height_tablet ?? null, min_height_mobile: current.min_height_mobile || 250, desktop_size: formatName(format), mobile_size: 'Adaptável' }
  if (format === 'responsive') return { width: rail ? current.width ?? 160 : null, desktop_size: 'Responsivo', mobile_size: 'Adaptável' }
  return { desktop_size: formatName(format), mobile_size: 'Adaptável' } // personalizado: configuração livre
}

/** Dimensões nominal e reservada de uma posição por dispositivo, para a prévia proporcional (nenhum valor inventado). */
export function dimensionsByDevice(form) {
  const size = standardSize(form.format)
  const heights = { desktop: Number(form.min_height_desktop) || 0, tablet: Number(form.min_height_tablet) || Number(form.min_height_desktop) || 0, mobile: Number(form.min_height_mobile) || 0 }
  const width = Number(form.width) || null
  return Object.fromEntries(['desktop', 'tablet', 'mobile'].map(device => {
    const shown = form[`show_${device}`] !== false
    const nominal = size ? { w: size.w, h: size.h } : null
    const adaptive = !size || (size.w > 336 && device !== 'desktop') || !width && !(size && size.w <= 336)
    return [device, { shown, nominal, reserved: { w: width ?? (size && size.w <= 336 ? size.w : null), h: heights[device] }, adaptive }]
  }))
}

/** Tipo de ponto da página onde a posição aparece, derivado dos metadados reais (formato, chave e seção). */
export function placementKind(item) {
  const key = String(item.key)
  const section = String(item.section || '')
  if (isRailKey(key) || /lateral/i.test(section)) return 'sidebar'
  if (item.format === 'in-article') return 'between-paragraphs'
  if (item.format === 'in-feed' || /grade/i.test(section) || /entre fileiras/i.test(item.location || '')) return 'between-cards'
  if (/(topo|abertura|superior|após o destaque|antes da grade)/i.test(section)) return 'top'
  if (/(inferior|fechamento|após a|antes dos conteúdos relacionados|após os)/i.test(section)) return 'bottom'
  return 'between-sections'
}
export const PLACEMENT_KIND_LABEL = { sidebar: 'Barra lateral', 'between-paragraphs': 'Entre parágrafos do artigo', 'between-cards': 'Entre grupos de cards', top: 'Parte superior (abaixo do título/abertura)', bottom: 'Parte inferior da página', 'between-sections': 'Entre seções da página' }

/** Localização para o filtro: superior, intermediária, lateral ou inferior. */
export function locationBucket(item) {
  const kind = placementKind(item)
  return kind === 'sidebar' ? 'lateral' : kind === 'top' ? 'superior' : kind === 'bottom' ? 'inferior' : 'intermediaria'
}
export const LOCATION_LABEL = { superior: 'Superior', intermediaria: 'Intermediária', lateral: 'Lateral', inferior: 'Inferior' }

/** O que significa "conteúdo mínimo" para cada tipo de posição (itens ≠ palavras). */
export function minContentUnit(item) {
  const key = String(item.key)
  if (key.startsWith('article-') && !isRailKey(key)) return { unit: 'palavras', help: 'Palavras do artigo: a posição só entra em artigos com pelo menos esse tamanho. (Nas posições in-article, o limite efetivo vem de Configurações › Publicidade interna.)' }
  if (isRailKey(key) && key.startsWith('article-')) return { unit: 'palavras', help: 'Palavras do artigo: a lateral só entra em artigos com pelo menos esse tamanho.' }
  if (item.format === 'in-feed' || /grade|listagem|fileira|cards|temas|categorias/i.test(`${item.section} ${item.location}`) || isRailKey(key)) return { unit: 'itens', help: 'Itens (cards, artigos, temas ou categorias) exibidos na página: a posição só entra quando a listagem tem pelo menos essa quantidade.' }
  return { unit: 'itens', help: 'Itens exibidos na página (não palavras): 0 significa sem exigência.' }
}

/** Classificação do campo do formulário de campanha: tipos que exigem anunciante (espelha ad_rules.KINDS_REQUIRING_ADVERTISER). */
export const KINDS_REQUIRING_ADVERTISER = ['external', 'publisher', 'bookstore', 'affiliate']
export const needsAdvertiser = kind => KINDS_REQUIRING_ADVERTISER.includes(kind)
