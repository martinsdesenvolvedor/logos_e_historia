/** Pesquisa integrada (/pesquisa e sugestões da navegação): utilitários puros, sem dependência do React. */

/** Filtros aceitos pela API /api/search/ (mesmos nomes na URL pública, para links compartilháveis). */
export const SEARCH_FILTERS = ['categoria', 'tema', 'area', 'periodo', 'seculo', 'ano_de', 'ano_ate', 'autor', 'idioma', 'tipo_documento', 'disponibilidade', 'publicado_de', 'publicado_ate']

export const SEARCH_ORDERS = [
  { value: '', label: 'Relevância' },
  { value: 'recentes', label: 'Mais recentes' },
  { value: 'antigos', label: 'Mais antigos' },
  { value: 'az', label: 'Título (A–Z)' },
  { value: 'za', label: 'Título (Z–A)' },
  { value: 'cronologica', label: 'Ordem cronológica' },
]

/** Abrangência da pesquisa (padrão: todos os resultados). */
export const SEARCH_SCOPES = [
  { value: '', label: 'Todos os resultados', hint: 'Títulos, resumos, texto integral e relacionamentos.' },
  { value: 'principais', label: 'Assuntos principais', hint: 'Títulos, resumos, sinônimos, temas e categorias; ignora menções isoladas no texto.' },
  { value: 'exata', label: 'Expressão exata', hint: 'As mesmas palavras, na mesma ordem.' },
]

export const SUGGEST_MIN = 2
export const QUERY_MAX = 120

/** Grupos de filtro com opções (facetas) vindas do backend: [parâmetro, chave da faceta, rótulo, “todos”]. */
export const FACET_GROUPS = [
  ['categoria', 'categories', 'Categoria', 'Todas as categorias'],
  ['tema', 'themes', 'Tema', 'Todos os temas'],
  ['area', 'areas', 'Área de conhecimento', 'Todas as áreas'],
  ['periodo', 'periods', 'Período histórico', 'Todos os períodos'],
  ['seculo', 'centuries', 'Século', 'Todos os séculos'],
  ['tipo_documento', 'doc_types', 'Tipo de documento', 'Todos os tipos'],
  ['idioma', 'languages', 'Idioma', 'Todos os idiomas'],
  ['disponibilidade', 'availability', 'Disponibilidade', 'Qualquer disponibilidade'],
]

/** Lê a pesquisa da URL: termo, aba, ordem, página e filtros (valores vazios descartados). */
export function readSearch(params) {
  const get = key => (params.get(key) || '').trim()
  const page = Number.parseInt(get('page') || '1', 10)
  return {
    q: get('q').slice(0, QUERY_MAX),
    tipo: get('tipo'),
    ordem: SEARCH_ORDERS.some(o => o.value === get('ordem')) ? get('ordem') : '',
    abrangencia: SEARCH_SCOPES.some(o => o.value === get('abrangencia')) ? get('abrangencia') : '',
    page: Number.isFinite(page) && page > 0 ? page : 1,
    filters: Object.fromEntries(SEARCH_FILTERS.map(key => [key, get(key)]).filter(([, value]) => value)),
  }
}

/** Caminho da API para o estado atual (a paginação é sempre do servidor). */
export function searchApiPath(state, pageSize = 20) {
  const query = new URLSearchParams()
  if (state.q) query.set('q', state.q)
  if (state.tipo) query.set('tipo', state.tipo)
  if (state.ordem) query.set('ordem', state.ordem)
  if (state.abrangencia) query.set('abrangencia', state.abrangencia)
  if (state.page > 1) query.set('pagina', String(state.page))
  query.set('por_pagina', String(pageSize))
  Object.entries(state.filters || {}).forEach(([key, value]) => query.set(key, value))
  return `/search/?${query.toString()}`
}

/** Link público para a página de resultados (Enter na navegação, “Ver todos os resultados”). */
export function searchPageHref(q) {
  const term = String(q || '').trim().slice(0, QUERY_MAX)
  return term ? `/pesquisa?q=${encodeURIComponent(term)}` : '/pesquisa'
}

export const suggestPath = q => {
  const term = String(q || '').trim().slice(0, QUERY_MAX)
  return term.length >= SUGGEST_MIN ? `/search/suggest/?q=${encodeURIComponent(term)}` : null
}

/** Filtros exibidos: somente grupos com opções reais nos resultados, ou o que já estiver aplicado. */
export function visibleFacets(facets, filters = {}) {
  return FACET_GROUPS
    .map(([param, key, label, all]) => ({ param, label, all, options: (facets?.[key] || []).map(o => ({ value: o.slug, label: `${o.name} (${o.count})` })) }))
    .filter(group => group.options.length || filters[group.param])
}

/** Campos livres: autoria, intervalo de anos (data histórica) e data de publicação (data editorial). */
export function visibleRanges(facets, filters = {}) {
  return {
    author: Boolean(facets?.has_author || filters.autor),
    years: Boolean(facets?.centuries?.length || filters.ano_de || filters.ano_ate),
    published: Boolean(facets?.has_published || filters.publicado_de || filters.publicado_ate),
  }
}

/** Abas: “Todos” + tipos com resultados (a aba ativa permanece mesmo sem resultados). */
export function visibleTabs(tabs = [], active = '') {
  const total = tabs.reduce((sum, tab) => sum + (tab.count || 0), 0)
  return [{ slug: '', label: 'Todos', count: total }, ...tabs.filter(tab => tab.count > 0 || tab.slug === active)]
}

/** Ano histórico legível: negativo = a.C. (nunca inventa datas: vazio fica vazio). */
export function yearLabel(value) {
  const n = Number.parseInt(value, 10)
  if (!Number.isFinite(n) || n === 0) return ''
  return n < 0 ? `${-n} a.C.` : `${n}`
}

/** Dicas de reformulação quando nada é encontrado (sem resultados inventados). */
export function reformulationTips(state) {
  const tips = []
  const words = state.q.split(/\s+/).filter(Boolean)
  if (Object.keys(state.filters || {}).length) tips.push('Remova alguns filtros para ampliar a pesquisa.')
  if (state.tipo) tips.push('Pesquise em “Todos” os tipos de conteúdo.')
  if (state.abrangencia) tips.push('Use a abrangência “Todos os resultados”, que inclui o texto integral e os relacionamentos.')
  if (/"/.test(state.q)) tips.push('Retire as aspas: elas exigem a expressão exata.')
  if (words.length > 3) tips.push('Use menos palavras, ou só as mais importantes.')
  tips.push('Confira a grafia ou tente um nome alternativo (por exemplo, o nome latino ou grego).')
  tips.push('Use um termo mais geral (um período, um tema ou um personagem).')
  return tips
}

/** Trechos com destaque: [[texto, destacado]] → objetos simples (o React escapa o texto; nada de HTML). */
export function snippetParts(segments) {
  if (!Array.isArray(segments)) return []
  return segments
    .filter(part => Array.isArray(part) && typeof part[0] === 'string' && part[0])
    .map(([text, highlighted], index) => ({ key: index, text, highlighted: Boolean(highlighted) }))
}

export const fmtCount = value => new Intl.NumberFormat('pt-BR').format(value || 0)
