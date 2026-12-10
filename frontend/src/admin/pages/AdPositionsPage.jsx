import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight, Search, Settings2 } from 'lucide-react'
import { api } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { DENSITY } from '../../lib/adPolicy'
import {
  COMPOSABLE_FORMATS, COMPOSITION_MODES, DEVICE_LABEL, FORMATS, LOCATION_LABEL, MAX_COLUMNS, PLACEMENT_KIND_LABEL, RAIL_FORMATS, VERTICAL_FORMATS,
  dimensionsByDevice, formatDescription, formatLabel, formatName, isRailKey, locationBucket, minContentUnit, placementKind, presetForFormat,
} from '../../lib/adFormats'
import { Badge, Failure, Field, Loading, Modal, Notice, PageHeader, useDebounced, useToast } from '../ui'
import { CompositionPreview, DimensionPreview, Help, LocationDiagram, Req, RequiredNote } from './adWidgets'

/** Módulos do portal (agrupamento das posições). Posição "global-*" = laterais globais. */
export const AD_MODULES = [['home', 'Home'], ['categories', 'Categorias'], ['themes', 'Temas'], ['library', 'Biblioteca de artigos'], ['saved', 'Meus artigos salvos'], ['article', 'Página de leitura'],
  ['characters', 'Personagens históricos'], ['events', 'Eventos históricos'], ['timeline', 'Linha do tempo'], ['glossary', 'Glossário'], ['documents', 'Documentos históricos'], ['global', 'Laterais globais (topo das páginas)']]
export const moduleOf = key => (AD_MODULES.find(([prefix]) => key.startsWith(`${prefix}-`)) || ['other', 'Demais páginas'])
const GLOBAL_PAGES = [['home', 'Home'], ['categories', 'Categorias'], ['themes', 'Temas'], ['library', 'Biblioteca'], ['saved', 'Meus artigos salvos'], ['article', 'Leitura']]
const PAGE_LABEL = { home: 'Home', categories: 'Categorias', themes: 'Temas', library: 'Biblioteca', saved: 'Salvos', article: 'Leitura' }
const devicesOf = item => [item.show_desktop && 'computador', item.show_tablet && 'tablet', item.show_mobile && 'celular'].filter(Boolean).join(', ') || 'nenhum'
const errorsOf = error => Object.fromEntries(Object.entries(error?.data || {}).map(([key, value]) => [key, Array.isArray(value) ? value.join(' ') : String(value)]))
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

/** Normaliza a composição para o formato do servidor ({} = anúncio único em todos os dispositivos). */
function packComposition(composition) {
  const out = {}
  for (const device of Object.keys(DEVICE_LABEL)) {
    const row = composition?.[device]
    if (row && row.mode !== 'single') out[device] = row.mode === 'auto' ? { mode: 'auto', allowed: [...row.allowed].sort() } : { mode: row.mode }
  }
  return out
}

/** Completa `allowed` quando a composição foi gravada só com o modo (dupla/tripla). */
function normalizeComposition(composition) {
  return Object.fromEntries(Object.entries(composition || {}).map(([device, row]) => [device, { ...row, allowed: row.mode === 'double' ? [2] : row.mode === 'triple' ? [3] : row.allowed?.length ? row.allowed : [1] }]))
}

/** Configuração completa de uma posição (validada no servidor; identificador e localização não mudam). */
function AdConfigModal({ item, onClose, onSaved }) {
  const rail = isRailKey(item.key)
  const isGlobal = item.key.startsWith('global-')
  const [form, setForm] = useState(() => ({ ...item, width: item.width ?? '', min_height_tablet: item.min_height_tablet ?? '', pages: item.pages || [], composition: normalizeComposition(item.composition) }))
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const set = (name, value) => setForm(current => ({ ...current, [name]: value }))
  const num = name => <input id={`ad-${name}`} type="number" min={0} value={form[name]} onChange={event => set(name, event.target.value)} />
  const kind = placementKind(item)
  const composable = !rail && COMPOSABLE_FORMATS.includes(form.format)
  const unit = minContentUnit(item)
  const dims = useMemo(() => dimensionsByDevice(form), [form])

  const changeFormat = format => {
    const preset = presetForFormat(format, { rail, current: { min_height_desktop: Number(form.min_height_desktop), min_height_tablet: form.min_height_tablet === '' ? null : Number(form.min_height_tablet), min_height_mobile: Number(form.min_height_mobile), width: form.width === '' ? null : Number(form.width) } })
    setForm(current => {
      const next = { ...current, format, ...Object.fromEntries(Object.entries(preset).map(([key, value]) => [key, value ?? ''])) }
      if (!COMPOSABLE_FORMATS.includes(format)) next.composition = {}
      return next
    })
    setNote(Object.keys(preset).some(key => key.startsWith('min_height') || key === 'width')
      ? `Dimensões atualizadas para o formato ${formatName(format)}: largura, alturas por dispositivo e referências. Revise antes de salvar; nada é gravado até clicar em Salvar.`
      : `Formato ${formatName(format)}: as dimensões atuais foram mantidas (configuração livre).`)
  }
  const setComposition = (device, change) => setForm(current => {
    const row = { ...(current.composition[device] || { mode: 'single', allowed: [1] }), ...change }
    if (change.mode === 'double') row.allowed = [2]
    if (change.mode === 'triple') row.allowed = [3]
    if (change.mode === 'single') row.allowed = [1]
    if (change.mode === 'auto' && (!row.allowed || row.allowed.length < 2)) row.allowed = [1, 2].concat(MAX_COLUMNS[device] >= 3 ? [3] : [])
    return { ...current, composition: { ...current.composition, [device]: row } }
  })

  const submit = async event => {
    event.preventDefault()
    const toNum = value => (value === '' || value === null ? null : Number(value))
    const payload = {
      label: form.label, section: form.section, format: form.format, width: toNum(form.width), desktop_size: form.desktop_size, mobile_size: form.mobile_size,
      min_height_desktop: toNum(form.min_height_desktop), min_height_tablet: toNum(form.min_height_tablet), min_height_mobile: toNum(form.min_height_mobile),
      show_desktop: form.show_desktop, show_tablet: form.show_tablet, show_mobile: form.show_mobile,
      min_viewport: toNum(form.min_viewport) ?? 0, priority: toNum(form.priority), min_content: toNum(form.min_content) ?? 0,
      composition: packComposition(form.composition),
      ...(isGlobal ? { pages: form.pages } : {}),
    }
    setBusy(true); setErrors({})
    try { await onSaved(item, payload); onClose() } catch (error) { setErrors(errorsOf(error)) } finally { setBusy(false) }
  }
  const formats = FORMATS.filter(([key]) => (rail ? RAIL_FORMATS.includes(key) : !VERTICAL_FORMATS.includes(key)))
  return (
    <Modal title={`Configurar posição · ${item.key}`} onClose={onClose} size="lg"
      footer={<><button type="button" className="adm-btn adm-btn-ghost" onClick={onClose}>Cancelar</button><button type="submit" form="ad-config" className="adm-btn adm-btn-primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar configuração'}</button></>}>
      <form id="ad-config" className="adm-ad-form" onSubmit={submit} noValidate>
        <div className="adm-ad-modalhead">
          <LocationDiagram kind={kind} side={item.key.includes('left') ? 'left' : 'right'} />
          <div><p className="adm-muted">{item.location}. Identificador <code>{item.key}</code> (não editável).</p><p className="adm-muted"><b>Onde aparece:</b> {PLACEMENT_KIND_LABEL[kind]} · localização {LOCATION_LABEL[locationBucket(item)].toLowerCase()}. <small>Esquema aproximado, sem capturar a página real.</small></p></div>
        </div>
        <RequiredNote />
        {errors.non_field_errors && <Notice tone="error">{errors.non_field_errors}</Notice>}
        <fieldset><legend>Identificação</legend>
          <Field label={<>Nome<Req /></>} htmlFor="ad-label" error={errors.label}><input id="ad-label" value={form.label} onChange={event => set('label', event.target.value)} maxLength={80} aria-required="true" /></Field>
          <Field label="Seção" htmlFor="ad-section" error={errors.section} hint="Ponto da página onde a reserva aparece."><input id="ad-section" value={form.section} onChange={event => set('section', event.target.value)} maxLength={120} /></Field>
        </fieldset>
        <fieldset><legend>Formato e dimensões</legend>
          <Field label={<>Formato<Req /></>} htmlFor="ad-format" error={errors.format} hint={formatDescription(form.format) ? `${formatName(form.format)}: ${formatDescription(form.format)}.` : undefined} className="adm-span-2">
            <select id="ad-format" value={form.format} onChange={event => changeFormat(event.target.value)}>{formats.map(([key]) => <option key={key} value={key}>{formatLabel(key)}</option>)}</select>
          </Field>
          {note && <p className="adm-formatnote adm-span-2" role="status">{note}</p>}
          <Field label="Largura reservada (px)" htmlFor="ad-width" error={errors.width} hint={rail ? 'Laterais: entre 120 e 300 px; formatos padronizados exigem a largura do formato.' : 'Vazio: ocupa a largura disponível, até o formato.'}>{num('width')}</Field>
          <Field label={<>Altura no computador (px)<Req /></>} htmlFor="ad-min_height_desktop" error={errors.min_height_desktop} hint="Formatos padronizados exigem a altura do formato (sem distorção).">{num('min_height_desktop')}</Field>
          {!rail && <Field label="Altura no tablet (px)" htmlFor="ad-min_height_tablet" error={errors.min_height_tablet} hint="Vazio: usa a altura do computador.">{num('min_height_tablet')}</Field>}
          {!rail && <Field label={<>Altura no celular (px)<Req /></>} htmlFor="ad-min_height_mobile" error={errors.min_height_mobile}>{num('min_height_mobile')}</Field>}
          <Field label="Referência no computador" htmlFor="ad-desktop_size" error={errors.desktop_size} hint="Texto informativo exibido na reserva."><input id="ad-desktop_size" value={form.desktop_size} onChange={event => set('desktop_size', event.target.value)} maxLength={40} /></Field>
          {!rail && <Field label="Referência no celular" htmlFor="ad-mobile_size" error={errors.mobile_size}><input id="ad-mobile_size" value={form.mobile_size} onChange={event => set('mobile_size', event.target.value)} maxLength={40} /></Field>}
          <div className="adm-span-2">
            <DimensionPreview dims={dims} />
            <Help title="Dimensão nominal × espaço reservado">
              <p><b>Nominal</b> é o tamanho da peça fornecida pelo anunciante (ex.: 970 × 90). <b>Reservado</b> é o espaço que a página guarda antes de a peça carregar, por dispositivo, para evitar deslocamentos. Faixas largas se adaptam à largura da tela; formatos estreitos (até 336 px) mantêm a altura em todos os dispositivos. A prévia é proporcional (escala ilustrativa) e nunca impõe dimensões incompatíveis com telas pequenas.</p>
            </Help>
          </div>
        </fieldset>
        {composable ? (
          <fieldset><legend>Composição de anúncios na posição</legend>
            <p className="adm-muted adm-span-2">Por padrão cada posição exibe <b>um anúncio</b>. Aqui você pode permitir blocos com 2 ou 3 anúncios lado a lado. A quantidade que aparece depende da <b>largura real do espaço</b> (nunca da janela): não há compressão, corte nem deformação. Um bloco conta como <b>uma interrupção</b> do texto, mas cada peça conta no limite de anúncios individuais do artigo.</p>
            {Object.keys(DEVICE_LABEL).map(device => {
              const row = form.composition[device] || { mode: 'single', allowed: [1] }
              return (
                <div key={device} className="adm-comp-device">
                  <Field label={DEVICE_LABEL[device]} htmlFor={`comp-${device}`} error={errors.composition}>
                    <select id={`comp-${device}`} value={row.mode} onChange={event => setComposition(device, { mode: event.target.value })}>
                      {COMPOSITION_MODES.filter(([mode]) => mode !== 'triple' || MAX_COLUMNS[device] >= 3).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
                    </select>
                  </Field>
                  {row.mode === 'auto' && (
                    <div className="adm-ad-checks" role="group" aria-label={`Quantidades permitidas no ${DEVICE_LABEL[device]}`}>
                      <b>Permitir:</b>{[1, 2, 3].filter(n => n <= MAX_COLUMNS[device]).map(n => <label key={n} className="adm-check"><input type="checkbox" checked={row.allowed.includes(n)} onChange={event => setComposition(device, { allowed: event.target.checked ? [...row.allowed, n] : row.allowed.filter(value => value !== n) })} /> {n}</label>)}
                    </div>
                  )}
                  {device === 'mobile' && <small className="adm-muted">Celular: preferencialmente um anúncio; no máximo dois quando couberem sem reduzir as peças.</small>}
                </div>
              )
            })}
            <div className="adm-span-2"><CompositionPreview composition={packComposition(form.composition)} format={form.format} />
              <Help title="Como a composição variável escolhe"><p>No modo variável o servidor sorteia, a cada visita, uma das quantidades permitidas, evitando repetir a do bloco anterior. Cada anúncio é escolhido individualmente pelo rodízio (mesmas regras de vigência, escopo, dispositivo, prioridade e peso), nunca repete a mesma campanha lado a lado e prefere anunciantes diferentes. Faltando peças elegíveis, o bloco simplesmente exibe menos anúncios. A escolha não muda enquanto a página está aberta.</p></Help>
            </div>
          </fieldset>
        ) : !rail && <Notice>O formato {formatName(form.format)} exibe sempre um anúncio por posição. Composições com 2 ou 3 anúncios lado a lado estão disponíveis para os formatos in-article, responsivo, 300 × 250, 336 × 280, 320 × 50, 320 × 100 e 728 × 90.</Notice>}
        <fieldset><legend>Exibição</legend>
          <div className="adm-ad-checks" role="group" aria-label="Dispositivos autorizados">
            {[['show_desktop', 'Computador'], ['show_tablet', 'Tablet'], ['show_mobile', 'Celular']].map(([name, label]) => <label key={name} className="adm-check"><input type="checkbox" checked={Boolean(form[name])} onChange={event => set(name, event.target.checked)} /> {label}</label>)}
          </div>
          {errors.show_desktop && <small className="adm-field-error">{errors.show_desktop}</small>}
          <Field label="Largura mínima da tela (px)" htmlFor="ad-min_viewport" error={errors.min_viewport} hint={isGlobal ? 'A verificação da margem livre real continua valendo.' : '0: sem exigência.'}>{num('min_viewport')}</Field>
          <Field label={<>Prioridade da posição (1 a 100)<Req /></>} htmlFor="ad-priority" error={errors.priority} hint="Não é a prioridade da campanha (1 a 5).">{num('priority')}</Field>
          <div className="adm-span-2"><Help title="Prioridade da posição × prioridade da campanha">
            <p><b>Prioridade da posição</b> (1 a 100, definida aqui): decide <i>quais posições ficam na página</i> quando há mais posições ativas do que o limite de anúncios por página permite — as de maior prioridade permanecem (limites por página, computador/tablet/celular: {Object.entries(PAGE_LABEL).map(([key, label]) => `${label} ${DENSITY.pages[key].desktop}/${DENSITY.pages[key].tablet}/${DENSITY.pages[key].mobile}`).join(' · ')}). Vale também para escolher as laterais da página.</p>
            <p><b>Prioridade da campanha</b> (1 a 5, em Campanhas): só atua no <i>rodízio por prioridade e peso</i>, definindo quais <i>campanhas</i> têm mais chance de ocupar uma posição já escolhida.</p>
            <p>Exemplo: com limite de 3 posições e 5 ativas, as 3 de maior prioridade da posição permanecem; em cada uma, a campanha exibida é sorteada pelo rodízio — a prioridade da campanha nunca coloca um anúncio numa posição que ficou fora do limite.</p>
          </Help></div>
          {!isGlobal && <Field label={`Conteúdo mínimo (${unit.unit})`} htmlFor="ad-min_content" error={errors.min_content} hint={`Quantidade mínima de ${unit.unit} para a posição aparecer; 0 = sem exigência.`}>{num('min_content')}</Field>}
          {!isGlobal && <div className="adm-span-2"><Help title={`O que é o conteúdo mínimo (${unit.unit})`}><p>{unit.help}</p><p><b>Atenção:</b> {unit.unit === 'palavras' ? 'palavras do texto do artigo' : 'itens exibidos na página'} — são unidades diferentes e não se convertem entre si. Esta posição usa <b>{unit.unit}</b>.</p></Help></div>}
          {isGlobal && <div className="adm-ad-checks" role="group" aria-label="Páginas autorizadas">
            <b>Páginas autorizadas</b>
            {GLOBAL_PAGES.map(([key, label]) => <label key={key} className="adm-check"><input type="checkbox" checked={form.pages.includes(key)} onChange={event => set('pages', event.target.checked ? [...form.pages, key] : form.pages.filter(page => page !== key))} /> {label}</label>)}
            {errors.pages && <small className="adm-field-error">{errors.pages}</small>}
            <small className="adm-muted">Nenhuma marcada: vale para todas as páginas acima.</small>
          </div>}
        </fieldset>
      </form>
    </Modal>
  )
}

function AdRow({ item, canEdit, busy, onSave, onConfigure }) {
  const vertical = isRailKey(item.key)
  const kind = placementKind(item)
  const unit = minContentUnit(item)
  const heights = vertical ? `${item.width || 160} × ${item.min_height_desktop}px` : `${item.min_height_desktop} / ${item.min_height_tablet ?? item.min_height_desktop} / ${item.min_height_mobile}px`
  const composed = Object.entries(item.composition || {}).filter(([, row]) => row.mode !== 'single')
  return (
    <li className="adm-ad-row">
      <LocationDiagram kind={kind} side={item.key.includes('left') ? 'left' : 'right'} compact />
      <div className="adm-ad-info">
        <b>{item.label}</b>
        <small><code>{item.key}</code> · {formatLabel(item.format)}{item.width ? ` · largura ${item.width}px` : ''}{item.section ? ` · ${item.section}` : ''}</small>
        <small className="adm-muted">{item.location}{vertical ? ' · somente quando houver margem livre real' : ''}</small>
        <small className="adm-muted"><Badge tone="neutral">{LOCATION_LABEL[locationBucket(item)]}</Badge> {PLACEMENT_KIND_LABEL[kind]}</small>
      </div>
      <div className="adm-ad-meta">
        <small><b>Alturas</b> {vertical ? heights : `${heights} (comp. / tablet / cel.)`}</small>
        <small><b>Dispositivos</b> {devicesOf(item)}{item.min_viewport ? ` · tela ≥ ${item.min_viewport}px` : ''}</small>
        <small><b>Prioridade</b> {item.priority}{item.min_content ? ` · mínimo ${item.min_content} ${unit.unit}` : ''}{vertical && item.pages?.length ? ` · ${item.pages.join(', ')}` : ''}</small>
        {composed.length > 0 && <small><b>Composição</b> {composed.map(([device, row]) => `${DEVICE_LABEL[device]}: ${row.mode === 'auto' ? `variável (${row.allowed.join('/')})` : row.mode === 'double' ? 'dupla' : 'tripla'}`).join(' · ')}</small>}
      </div>
      <div className="adm-ad-state">
        {canEdit && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => onConfigure(item)} disabled={busy}><Settings2 size={15} aria-hidden="true" /> Configurar</button>}
        {canEdit
          ? <label className="adm-check"><input type="checkbox" checked={item.active} disabled={busy} onChange={event => onSave(item, { active: event.target.checked }).catch(() => {})} /> {item.active ? 'Ativo' : 'Desativado'}</label>
          : <Badge tone={item.active ? 'green' : 'neutral'}>{item.active ? 'Ativo' : 'Desativado'}</Badge>}
      </div>
    </li>
  )
}

const EMPTY_FILTERS = { q: '', module: '', state: '', device: '', where: '' }

/** Espaços publicitários por página (reserva visual; sem rede de anúncios nem código de terceiros). */
export function AdPlacementsPage({ embedded = false }) {
  const { can } = useAdmin()
  const toast = useToast()
  const canEdit = can('articles.change_adplacement')
  const [state, setState] = useState({ status: 'loading', data: [], error: null })
  const [busyId, setBusyId] = useState(null)
  const [editing, setEditing] = useState(null)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [open, setOpen] = useState({})
  const [filtersOpen, setFiltersOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 760)
  const q = useDebounced(filters.q, 200)
  const load = () => api.get('/ads/').then(data => setState({ status: 'success', data, error: null }), error => setState({ status: 'error', data: [], error }))
  useEffect(() => { load() }, [])
  const update = async (item, changes) => {
    setBusyId(item.id)
    try { const saved = await api.patch(`/ads/${item.id}/`, changes); setState(s => ({ ...s, data: s.data.map(row => (row.id === saved.id ? saved : row)) })); toast('Espaço publicitário atualizado.') } catch (error) { toast(error.message, 'error'); throw error } finally { setBusyId(null) }
  }
  const rows = state.data
  const filtering = Boolean(q || filters.module || filters.state || filters.device || filters.where)
  const visible = useMemo(() => rows.filter(item => {
    const text = `${item.label} ${item.key} ${item.section} ${item.location}`.toLowerCase()
    return (!q || text.includes(q.trim().toLowerCase()))
      && (!filters.module || moduleOf(item.key)[0] === filters.module)
      && (!filters.state || (filters.state === 'active') === item.active)
      && (!filters.device || item[`show_${filters.device}`])
      && (!filters.where || locationBucket(item) === filters.where)
  }), [rows, q, filters.module, filters.state, filters.device, filters.where])
  const groups = useMemo(() => [...AD_MODULES, ['other', 'Demais páginas']].map(([prefix, title]) => [prefix, title, visible.filter(item => moduleOf(item.key)[0] === prefix), rows.filter(item => moduleOf(item.key)[0] === prefix)]).filter(([, , , all]) => all.length), [visible, rows])
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <Failure error={state.error} onRetry={load} />
  const active = rows.filter(item => item.active).length
  const isOpen = prefix => (prefix in open ? open[prefix] : filtering)
  const setAll = value => setOpen(Object.fromEntries(groups.map(([prefix]) => [prefix, value])))
  const set = (name, value) => setFilters(current => ({ ...current, [name]: value }))
  const bySection = items => { const map = new Map(); [...items].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key)).forEach(item => { const name = item.section || 'Outras posições'; map.set(name, [...(map.get(name) || []), item]) }); return [...map] }
  return (
    <>
      {!embedded && <PageHeader title="Publicidade" subtitle="Posições reservadas no portal, por página. Desativado, o espaço não ocupa lugar nem é carregado." />}
      <Notice>Um espaço ativo exibe a peça da campanha elegível pelo rodízio ou, sem campanha e com a reserva ligada, apenas a indicação “Publicidade · Espaço reservado”, com altura fixa para evitar deslocamentos.</Notice>
      <div className="adm-ad-toolbar" role="region" aria-label="Pesquisa e filtros das posições">
        <div className="adm-ad-toolbar-main">
          <div className="adm-search"><Search size={16} aria-hidden="true" /><label className="adm-sr" htmlFor="pos-q">Pesquisar posição por nome ou identificador</label><input id="pos-q" type="search" value={filters.q} onChange={event => set('q', event.target.value)} placeholder="Nome ou identificador (ex.: article-02)" /></div>
          <span className="adm-ad-count" aria-live="polite"><b>{visible.length}</b> de {rows.length} posições · {active} ativas · {rows.length - active} desativadas</span>
          <button type="button" className="adm-btn adm-btn-ghost" aria-expanded={filtersOpen} aria-controls="pos-filters" onClick={() => setFiltersOpen(value => !value)}>Filtros{filtering ? ' •' : ''}</button>
          <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setAll(true)}>Expandir tudo</button>
          <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setAll(false)}>Recolher tudo</button>
        </div>
        <div id="pos-filters" className="adm-ad-toolbar-filters" hidden={!filtersOpen}>
          <Field label="Módulo" htmlFor="pos-mod"><select id="pos-mod" value={filters.module} onChange={event => set('module', event.target.value)}><option value="">Todos os módulos</option>{[...AD_MODULES, ['other', 'Demais páginas']].filter(([prefix]) => rows.some(item => moduleOf(item.key)[0] === prefix)).map(([prefix, title]) => <option key={prefix} value={prefix}>{title}</option>)}</select></Field>
          <Field label="Situação" htmlFor="pos-state"><select id="pos-state" value={filters.state} onChange={event => set('state', event.target.value)}><option value="">Ativas e desativadas</option><option value="active">Somente ativas</option><option value="inactive">Somente desativadas</option></select></Field>
          <Field label="Dispositivo" htmlFor="pos-dev"><select id="pos-dev" value={filters.device} onChange={event => set('device', event.target.value)}><option value="">Todos os dispositivos</option>{Object.entries(DEVICE_LABEL).map(([key, label]) => <option key={key} value={key}>Exibe no {label.toLowerCase()}</option>)}</select></Field>
          <Field label="Localização" htmlFor="pos-where"><select id="pos-where" value={filters.where} onChange={event => set('where', event.target.value)}><option value="">Todas as localizações</option>{Object.entries(LOCATION_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
          <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setFilters(EMPTY_FILTERS)} disabled={!filtering}>Limpar filtros</button>
        </div>
      </div>
      {visible.length === 0 && <Notice>Nenhuma posição corresponde à pesquisa e aos filtros. <button type="button" className="adm-link-btn" onClick={() => setFilters(EMPTY_FILTERS)}>Limpar filtros</button></Notice>}
      {groups.filter(([, , items]) => items.length).map(([prefix, title, items, all]) => {
        const activeCount = all.filter(item => item.active).length
        const expanded = isOpen(prefix)
        return (
          <section key={prefix} className="adm-ad-group adm-ad-acc">
            <h3><button type="button" className="adm-ad-acc-head" aria-expanded={expanded} aria-controls={`grp-${prefix}`} onClick={() => setOpen(current => ({ ...current, [prefix]: !expanded }))}>
              {expanded ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}<span>{title}</span>
              <small>{plural(all.length, 'posição', 'posições')} · {activeCount} {activeCount === 1 ? 'ativa' : 'ativas'} · {all.length - activeCount} {all.length - activeCount === 1 ? 'desativada' : 'desativadas'}{filtering ? ` · mostrando ${items.length}` : ''}</small>
            </button></h3>
            <div id={`grp-${prefix}`} hidden={!expanded}>
              {bySection(items).map(([section, list]) => (
                <div key={section} className="adm-ad-section"><h4>{section} <small>{list.length} · {list.filter(item => item.active).length} {list.filter(item => item.active).length === 1 ? 'ativa' : 'ativas'}</small></h4>
                  <ul>{list.map(item => <AdRow key={item.id} item={item} canEdit={canEdit} busy={busyId === item.id} onSave={update} onConfigure={setEditing} />)}</ul>
                </div>
              ))}
            </div>
          </section>
        )
      })}
      {editing && <AdConfigModal item={editing} onClose={() => setEditing(null)} onSaved={update} />}
      <details className="adm-ad-group adm-ad-density">
        <summary><span>Política de densidade (somente leitura)</span><small>ativa ≠ exibida: cada posição ativa ainda passa por estas regras</small></summary>
        <div className="adm-ad-density-body">
          <table><thead><tr><th>Página</th><th>Computador</th><th>Tablet</th><th>Celular</th><th>Laterais</th></tr></thead>
            <tbody>{Object.entries(PAGE_LABEL).map(([key, label]) => <tr key={key}><td>{label}</td><td>{DENSITY.pages[key].desktop}</td><td>{DENSITY.pages[key].tablet}</td><td>{DENSITY.pages[key].mobile}</td><td>{DENSITY.rails[key]}</td></tr>)}</tbody></table>
          <p className="adm-muted">Listagens: no máximo 1 anúncio do fluxo a cada {DENSITY.itemsPerAd} itens exibidos. Grades: anúncios só entre fileiras completas ou em espaços livres naturais, sem criar fileira isolada; 12 itens por página sempre. Laterais: só no computador, dentro da própria região da página e com margem real suficiente. Leitura: os anúncios internos seguem os limites de Configurações › Publicidade interna, sempre entre blocos completos. Nada aparece em páginas vazias, com erro ou na impressão.</p>
          <p className="adm-muted">Pré-visualização de todas as posições elegíveis (ignora só os limites de quantidade): abra a página do site com <code>?anuncios=todos</code> estando com o painel aberto.</p>
        </div>
      </details>
      <p className="adm-muted"><Link to="/painel-admin/pagina-inicial">Configurar a publicação em destaque</Link></p>
    </>
  )
}
