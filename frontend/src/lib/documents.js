/**
 * Documentos históricos · regras de apresentação compartilhadas (página pública, pré-visualização do painel e modelo do ensaio).
 * O backend já entrega somente o que pode ser exibido (direitos verificados); aqui só se decide o que tem conteúdo.
 */
export const AVAILABILITY = [
  { slug: 'integral', label: 'Documento integral' },
  { slug: 'externa', label: 'Consulta no acervo original' },
  { slug: 'comentado', label: 'Documento comentado' },
]
export const ORDERS = [
  { value: '', label: 'Mais recentes no portal' },
  { value: 'cronologica', label: 'Cronologia histórica' },
  { value: 'alfabetica', label: 'Ordem alfabética' },
]
export const REFERENCE_GROUPS = [
  ['studied', 'Documento histórico estudado'],
  ['primary', 'Fontes primárias'],
  ['cited', 'Obras citadas e consultadas'],
  ['edition', 'Edições e traduções utilizadas'],
]
const CONTEXT = [
  ['introduction', 'Apresentação'],
  ['historical_context', 'Contextualização histórica'],
  ['structure', 'Conteúdo e estrutura'],
  ['significance', 'Importância histórica'],
  ['reception', 'Recepção histórica'],
]

export const fold = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export const hasText = html => Boolean(String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim())

/** Seções de contexto preenchidas (aba “Contexto”). */
export const contextSections = doc => CONTEXT.filter(([key]) => hasText(doc[key]))

/** Abas de leitura, somente as que têm conteúdo (nenhuma aba vazia, nenhum botão sem função).
 * As referências ficam ao final da página (“Referências bibliográficas e fontes”), não numa aba. */
export function readingTabs(doc) {
  return [
    contextSections(doc).length ? { id: 'contexto', label: 'Contexto' } : null,
    hasText(doc.original_text?.html) || hasText(doc.transcription?.html) ? { id: 'transcricao', label: 'Transcrição' } : null,
    hasText(doc.translation?.html) ? { id: 'traducao', label: 'Tradução' } : null,
    hasText(doc.notes) || hasText(doc.commentary) ? { id: 'notas', label: 'Notas' } : null,
  ].filter(Boolean)
}

/** Ações disponíveis: só aparecem quando funcionam (link oficial, arquivo autorizado, aba existente). */
export function documentActions(doc) {
  const tabs = new Set(readingTabs(doc).map(t => t.id))
  return [
    doc.provenance?.source_url ? { key: 'fonte', label: 'Consultar documento no acervo original', href: doc.provenance.source_url, external: true } : null,
    doc.file?.url ? { key: 'ver', label: 'Visualizar documento', href: doc.file.url, external: true } : null,
    doc.file?.download_url ? { key: 'baixar', label: 'Baixar PDF', href: doc.file.download_url, download: true } : null,
    tabs.has('transcricao') ? { key: 'transcricao', label: 'Consultar transcrição', tab: 'transcricao' } : null,
    tabs.has('traducao') ? { key: 'traducao', label: 'Consultar tradução', tab: 'traducao' } : null,
  ].filter(Boolean)
}

export const hasReferences = doc => REFERENCE_GROUPS.some(([key]) => doc.references?.[key]?.length)

export const centuryOf = year => (year ? Math.floor((Math.abs(year) - 1) / 100) + 1 : null)

/** Filtros e ordens da API (/api/documents/), reproduzidos para o modelo do ensaio. */
export function filterDocuments(items, params = {}) {
  const words = fold(params.q).split(/\s+/).filter(Boolean)
  const century = Number(params.seculo) || 0
  let rows = items.filter(doc => {
    const text = fold([doc.title, doc.original_title, doc.author, doc.type?.name, doc.summary, doc.language].join(' '))
    if (!words.every(w => text.includes(w))) return false
    if (params.tipo && doc.type?.slug !== params.tipo) return false
    if (params.area && !(doc.area_slugs || []).includes(params.area)) return false
    if (params.periodo && doc.period?.slug !== params.periodo) return false
    if (params.idioma && fold(doc.language) !== fold(params.idioma)) return false
    if (params.disponibilidade && !(doc.availability || []).includes(params.disponibilidade)) return false
    if (century) {
      const year = doc.start?.year
      if (!year || Math.sign(year) !== Math.sign(century) || centuryOf(year) !== Math.abs(century)) return false
    }
    return true
  })
  const byTitle = (a, b) => fold(a.title).localeCompare(fold(b.title), 'pt-BR')
  if (params.ordem === 'alfabetica') rows = [...rows].sort(byTitle)
  else if (params.ordem === 'cronologica') rows = [...rows].sort((a, b) => (a.start?.year ?? Infinity) - (b.start?.year ?? Infinity) || byTitle(a, b))
  return { count: rows.length, results: rows }
}

export const formatBytes = size => (size >= 1048576 ? `${(size / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(size / 1024))} KB`)
