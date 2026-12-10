/** Linha do tempo · regras puras do painel (testadas em tests/timeline.test.mjs). */
export const ENTRY_KINDS = [
  { value: 'event', label: 'Evento' },
  { value: 'birth', label: 'Nascimento' },
  { value: 'death', label: 'Falecimento' },
  { value: 'life', label: 'Vida (nascimento a falecimento)' },
]
export const PERSON_MARKERS = ENTRY_KINDS.filter(k => k.value !== 'event')

/** Marcos que um resultado do “+ Adicionar” admite: precisa de data conhecida e não pode repetir marco existente. */
export function markerOptions(item, type) {
  const info = item?.timeline || { available: {}, existing: [] }
  const kinds = type === 'person' ? PERSON_MARKERS : ENTRY_KINDS.slice(0, 1)
  return kinds.map(k => ({ ...k, available: Boolean(info.available[k.value]), existing: info.existing.includes(k.value) }))
    .map(k => ({ ...k, selectable: k.available && !k.existing, reason: k.existing ? 'já na linha do tempo' : k.available ? '' : 'data desconhecida' }))
}

/** Estado do item na pesquisa: desabilitado quando nenhum marco novo é possível. */
export function lookupState(item, type) {
  const options = markerOptions(item, type)
  if (options.some(o => o.selectable)) return { disabled: false, label: 'Adicionar' }
  return { disabled: true, label: options.some(o => o.existing) ? 'Já adicionado' : 'Sem data conhecida' }
}
