import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ban, CheckCircle2, Circle, Pencil, Plus, RotateCcw, Save, Undo2 } from 'lucide-react'
import { api, qs } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { Badge, Card, ConfirmDialog, Empty, Failure, Field, ListState, Loading, Modal, Notice, PageHeader, Pagination, StatCard, fmtDate, fmtDateTime, fmtNumber, useAdminList, useDebounced, useToast } from '../ui'
import { missingRequired, onlyActiveChanged, validateAdvertiser } from '../../lib/advertiser'
import { DEVICE_LABEL, needsAdvertiser } from '../../lib/adFormats'
import { individualBudget } from '../../lib/adLayout'
import { AdPlacementsPage, AD_MODULES, moduleOf } from './AdPositionsPage'
import { AdCreativeModal } from './AdCreativeEditor'
import { Help, PhoneInput, Req, RequiredNote, ShareBar } from './adWidgets'

const KINDS = { external: 'Anunciante externo', book: 'Divulgação de livro', publisher: 'Editora', bookstore: 'Livraria', course: 'Curso ou produto educacional', own: 'Produto próprio', ebook: 'E-book', affiliate: 'Link de afiliado', institutional: 'Institucional' }
const STATES = { draft: 'Rascunho', active: 'Ativa', paused: 'Pausada', archived: 'Arquivada' }
const EFFECTIVE = { draft: ['Rascunho', 'neutral'], scheduled: ['Agendada', 'gold'], active: ['Ativa', 'green'], paused: ['Pausada', 'gold'], ended: ['Encerrada', 'red'], archived: ['Arquivada', 'neutral'] }
const MODULES = { home: 'Home', library: 'Biblioteca de artigos', article: 'Página de leitura', categories: 'Categorias', themes: 'Temas', saved: 'Artigos salvos', bibliography: 'Bibliografia', characters: 'Personagens históricos', events: 'Eventos históricos', timeline: 'Linha do tempo', glossary: 'Glossário', documents: 'Documentos históricos', search: 'Pesquisa integrada', encyclopedia: 'Enciclopédia' }
const STRATEGY_TEXT = {
  balanced: 'Todas as campanhas elegíveis têm a mesma chance, independentemente do peso e da prioridade.',
  weighted: 'A chance de cada campanha elegível é proporcional ao seu peso (pesos 1, 2 e 1 resultam em cerca de 25%, 50% e 25% das oportunidades).',
  priority: 'A faixa de prioridade mais alta presente recebe a parcela definida abaixo; as demais faixas dividem o restante em proporção ao seu nível, e dentro de cada faixa vale o peso.',
}
const toLocalInput = value => (value ? new Date(new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
const fromLocalInput = value => (value ? new Date(value).toISOString() : null)
const errs = error => Object.fromEntries(Object.entries(error?.data || {}).map(([key, value]) => [key, Array.isArray(value) ? value.join(' ') : String(value)]))
const pct = value => (value === null || value === undefined ? '—' : `${value.toLocaleString('pt-BR')}%`)

const PAGE_OPTIONS = { pageSize: 10, sizes: [10, 25, 50], url: false } // listagens de anunciantes e campanhas (paginadas no servidor)

function useLoad(path, deps = []) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const load = useCallback(() => { setState(s => ({ ...s, status: s.data ? 'refreshing' : 'loading' })); return api.get(path).then(data => setState({ status: 'success', data, error: null }), error => setState({ status: 'error', data: null, error })) }, [path]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [load, ...deps]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: load }
}

/** Seletor amigável de posição: pesquisa por nome ou identificador, agrupado por módulo (o identificador técnico segue como complemento). */
function PositionSelect({ positions, value, onChange }) {
  const [q, setQ] = useState('')
  const groups = useMemo(() => {
    const text = q.trim().toLowerCase()
    const list = (positions || []).filter(p => !text || `${p.label} ${p.key} ${p.section}`.toLowerCase().includes(text) || p.key === value)
    return [...AD_MODULES, ['other', 'Demais páginas']].map(([prefix, title]) => [title, list.filter(p => moduleOf(p.key)[0] === prefix)]).filter(([, items]) => items.length)
  }, [positions, q, value])
  return (
    <div className="adm-possel">
      <input type="search" aria-label="Buscar posição por nome ou identificador" value={q} onChange={event => setQ(event.target.value)} placeholder="Buscar posição…" />
      <select id="f-pl" value={value} onChange={event => onChange(event.target.value)}>
        <option value="">Todas as posições</option>
        {groups.map(([title, items]) => <optgroup key={title} label={title}>{items.map(p => <option key={p.key} value={p.key}>{p.label} ({p.key})</option>)}</optgroup>)}
      </select>
    </div>
  )
}

/* ---------------------------------------------------------------- Visão geral */
function Overview() {
  const [filters, setFilters] = useState({ since: '', until: '', campaign: '', advertiser: '', module: '', placement: '', device: '' })
  const campaigns = useLoad('/ad-campaigns/choices/')
  const advertisers = useLoad('/ad-advertisers/choices/')
  const positions = useLoad('/ads/')
  const report = useLoad(`/ad-report/${qs(filters)}`)
  const set = (name, value) => setFilters(current => ({ ...current, [name]: value }))
  if (report.status === 'error') return <Failure error={report.error} onRetry={report.reload} />
  if (!report.data) return <Loading />
  const data = report.data
  const counts = data.summary.campaigns
  const none = !data.summary.impressions && !data.summary.clicks
  const panel = (title, rows, label) => (
    <section className={`adm-panel ${rows.length ? 'has-data' : 'is-empty'}`} aria-label={title}>
      <h3>{title}</h3>
      {rows.length === 0 ? <p className="adm-panel-empty">Sem dados no período.</p> : (
        <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>{title.replace('Desempenho por ', '').replace('Evolução por ', '')}</th><th>Impressões visíveis</th><th>Cliques</th><th>CTR</th></tr></thead>
          <tbody>{rows.map((row, index) => <tr key={index}><td>{label(row)}</td><td>{fmtNumber(row.impressions)}</td><td>{fmtNumber(row.clicks)}</td><td>{pct(row.ctr)}</td></tr>)}</tbody></table></div>
      )}
    </section>
  )
  return (
    <>
      <div className="adm-stats">
        <StatCard label="Anunciantes" value={fmtNumber(data.summary.advertisers)} />
        <StatCard label="Campanhas ativas" value={fmtNumber(counts.active || 0)} />
        <StatCard label="Agendadas" value={fmtNumber(counts.scheduled || 0)} />
        <StatCard label="Pausadas" value={fmtNumber(counts.paused || 0)} />
        <StatCard label="Encerradas" value={fmtNumber(counts.ended || 0)} />
        <StatCard label="Impressões visíveis" value={fmtNumber(data.summary.impressions)} hint="no período" />
        <StatCard label="Cliques" value={fmtNumber(data.summary.clicks)} hint="no período" />
        <StatCard label="CTR" value={pct(data.summary.ctr)} hint={data.summary.impressions ? 'taxa de cliques' : 'sem impressões'} />
      </div>
      <p className="adm-ctr-note"><b>CTR — Taxa de cliques.</b> Representa a proporção de cliques em relação às impressões visíveis. Fórmula: <b>CTR = (cliques ÷ impressões visíveis) × 100</b>.{!data.summary.impressions && ' Sem impressões visíveis no período, o CTR não é calculado (aparece como “—”), para evitar divisão por zero e resultados enganosos.'}</p>
      <Card title="Filtros">
        <div className="adm-ad-filters">
          <Field label="De" htmlFor="f-since"><input id="f-since" type="date" value={filters.since} onChange={e => set('since', e.target.value)} /></Field>
          <Field label="Até" htmlFor="f-until"><input id="f-until" type="date" value={filters.until} onChange={e => set('until', e.target.value)} /></Field>
          <Field label="Anunciante" htmlFor="f-adv"><select id="f-adv" value={filters.advertiser} onChange={e => set('advertiser', e.target.value)}><option value="">Todos</option>{(advertisers.data || []).map(a => <option key={a.id} value={a.id}>{a.trade_name || a.name}</option>)}</select></Field>
          <Field label="Campanha" htmlFor="f-camp"><select id="f-camp" value={filters.campaign} onChange={e => set('campaign', e.target.value)}><option value="">Todas</option>{(campaigns.data || []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Módulo" htmlFor="f-mod"><select id="f-mod" value={filters.module} onChange={e => set('module', e.target.value)}><option value="">Todos</option>{Object.entries(MODULES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
          <Field label="Posição" htmlFor="f-pl" hint="Nome legível; o identificador técnico aparece entre parênteses."><PositionSelect positions={positions.data} value={filters.placement} onChange={value => set('placement', value)} /></Field>
          <Field label="Dispositivo" htmlFor="f-dev"><select id="f-dev" value={filters.device} onChange={e => set('device', e.target.value)}><option value="">Todos</option>{Object.entries(DEVICE_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        </div>
        <p className="adm-muted">Período exibido: {fmtDate(data.period.since)} a {fmtDate(data.period.until)}. {data.criteria}</p>
      </Card>
      {none && <Notice>Ainda não há impressões visíveis nem cliques registrados neste período. Os números aparecem à medida que visitantes reais veem as campanhas ativas; nada é estimado ou simulado aqui.</Notice>}
      <div className="adm-panels">
        {panel('Desempenho por campanha', data.by_campaign, row => row.campaign__name)}
        {panel('Desempenho por peça', data.by_creative, row => row.creative_name || `Peça ${row.creative_id}`)}
        {panel('Desempenho por posição', data.by_placement, row => { const found = (positions.data || []).find(p => p.key === row.placement_key); return <><code>{row.placement_key}</code>{found && <small> {found.label}</small>}</> })}
        {panel('Desempenho por módulo', data.by_module, row => MODULES[row.module] || row.module)}
        {panel('Desempenho por dispositivo', data.by_device, row => DEVICE_LABEL[row.device] || row.device)}
        {panel('Evolução por dia', data.by_day, row => fmtDate(row.date))}
      </div>
    </>
  )
}

/* ---------------------------------------------------------------- Anunciantes */
const EMPTY_ADVERTISER = { name: '', trade_name: '', contact_name: '', email: '', phone: '', website: '', notes: '', active: true }

function AdvertiserModal({ item, onClose, onSaved }) {
  const toast = useToast()
  const [form, setForm] = useState(item || EMPTY_ADVERTISER)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const set = (name, value) => setForm(current => ({ ...current, [name]: value }))
  const text = (name, label, props = {}, required = false) => <Field label={required ? <>{label}<Req /></> : label} htmlFor={`adv-${name}`} error={errors[name]}><input id={`adv-${name}`} value={form[name]} onChange={e => set(name, e.target.value)} aria-required={required || undefined} {...props} /></Field>
  const submit = async event => {
    event.preventDefault(); setErrors({})
    const statusOnly = onlyActiveChanged(item, form) // cadastro antigo pode ser ativado/desativado sem inventar contatos
    const found = statusOnly ? {} : validateAdvertiser(form)
    if (Object.keys(found).length) { setErrors(found); document.getElementById(`adv-${Object.keys(found)[0]}`)?.focus(); return }
    setBusy(true)
    try { const saved = item?.id ? await api.patch(`/ad-advertisers/${item.id}/`, statusOnly ? { active: form.active } : form) : await api.post('/ad-advertisers/', form); toast(item?.id ? 'Anunciante atualizado.' : 'Anunciante cadastrado.'); onSaved(saved); onClose() } catch (error) { setErrors(errs(error)); if (!Object.keys(errs(error)).length) toast(error.message, 'error') } finally { setBusy(false) }
  }
  return (
    <Modal title={item?.id ? 'Editar anunciante' : 'Novo anunciante'} onClose={onClose} size="lg" footer={<><button type="button" className="adm-btn adm-btn-ghost" onClick={onClose}>Cancelar</button><button type="submit" form="adv-form" className="adm-btn adm-btn-primary" disabled={busy}><Save size={16} aria-hidden="true" /> {busy ? 'Salvando…' : 'Salvar anunciante'}</button></>}>
      <form id="adv-form" onSubmit={submit} noValidate className="adm-grid-2">
        <div className="adm-span-2">
          <p className="adm-required-note"><span className="adm-req" aria-hidden="true">*</span> Obrigatórios: nome ou razão social, responsável, e-mail e telefone de contato. Nome comercial, site e observações são opcionais.</p>
          {item?.id && missingRequired(item).length > 0 && <Notice>Cadastro anterior à exigência de contato completo. Para salvar alterações, preencha os campos marcados; apenas ativar ou desativar continua permitido.</Notice>}
        </div>
        {text('name', 'Nome ou razão social', { maxLength: 160 }, true)}
        {text('trade_name', 'Nome comercial', { maxLength: 160 })}
        {text('contact_name', 'Responsável', { maxLength: 120 }, true)}
        {text('email', 'E-mail de contato', { type: 'email', maxLength: 254 }, true)}
        <Field label={<>Telefone de contato<Req /></>} htmlFor="adv-phone" error={errors.phone} hint="Digite só números: (47) 99999-0000 ou (47) 3334-1234. Para número internacional, comece com + e o código do país."><PhoneInput id="adv-phone" aria-required="true" value={form.phone} onChange={value => set('phone', value)} maxLength={20} /></Field>
        {text('website', 'Site institucional', { maxLength: 300, placeholder: 'https://…' })}
        <Field label="Observações administrativas" htmlFor="adv-notes" error={errors.notes} className="adm-ref-wide"><textarea id="adv-notes" rows={3} value={form.notes} onChange={e => set('notes', e.target.value)} /></Field>
        <label className="adm-check"><input type="checkbox" checked={form.active} onChange={e => set('active', e.target.checked)} /> Ativo (anunciantes inativos não têm campanhas exibidas)</label>
        <p className="adm-muted adm-ref-wide">Estes dados são administrativos: nunca aparecem no site nem nas APIs públicas.</p>
      </form>
    </Modal>
  )
}

function Advertisers({ canEdit }) {
  const [q, setQ] = useState('')
  const [active, setActive] = useState('')
  const search = useDebounced(q)
  const list = useAdminList('/ad-advertisers/', { q: search.trim(), active }, PAGE_OPTIONS)
  const [editing, setEditing] = useState(null)
  const filtered = Boolean(search.trim() || active)
  return (
    <Card title="Anunciantes" actions={canEdit && <button className="adm-btn adm-btn-primary" onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" /> Novo anunciante</button>}>
      <div className="adm-ad-filters">
        <Field label="Pesquisar" htmlFor="adv-q"><input id="adv-q" type="search" value={q} maxLength={100} onChange={e => setQ(e.target.value)} placeholder="Nome, nome comercial, responsável ou e-mail" /></Field>
        <Field label="Situação" htmlFor="adv-st"><select id="adv-st" value={active} onChange={e => setActive(e.target.value)}><option value="">Todos</option><option value="true">Ativos</option><option value="false">Inativos</option></select></Field>
      </div>
      <ListState list={list} empty={filtered ? <Empty title="Nenhum resultado">Nenhum anunciante corresponde à pesquisa ou ao filtro.</Empty> : <Empty title="Nenhum anunciante cadastrado">Cadastre o primeiro anunciante para vinculá-lo a campanhas.</Empty>}>
        <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Anunciante</th><th>Contato</th><th>Campanhas</th><th>Situação</th><th /></tr></thead><tbody>
          {list.rows.map(a => <tr key={a.id}><td data-label="Anunciante"><span><b>{a.name}</b>{a.trade_name && <small className="adm-cell-sub">{a.trade_name}</small>}</span></td><td data-label="Contato"><span>{a.contact_name || '—'}<small className="adm-cell-sub">{a.email}</small>{a.phone && <small className="adm-cell-sub">{a.phone}</small>}</span></td><td data-label="Campanhas">{a.campaigns_count}</td><td data-label="Situação"><Badge tone={a.active ? 'green' : 'neutral'}>{a.active ? 'Ativo' : 'Inativo'}</Badge></td>
            <td className="adm-row-actions">{canEdit && <button className="adm-btn adm-btn-ghost" onClick={() => setEditing(a)}><Pencil size={14} aria-hidden="true" /> Editar</button>}</td></tr>)}
        </tbody></table></div>
      </ListState>
      {list.count > 0 && <Pagination list={list} noun={['anunciante', 'anunciantes']} edges />}
      {editing && <AdvertiserModal item={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={list.reload} />}
    </Card>
  )
}

/* ---------------------------------------------------------------- Campanhas */
const EMPTY_CAMPAIGN = { name: '', advertiser: '', kind: 'external', description: '', state: 'draft', starts_at: '', ends_at: '', priority: 3, weight: 1, everywhere: false, modules: [], placements: [], show_desktop: true, show_tablet: true, show_mobile: true, notes: '' }

function PriorityHelp() {
  return (
    <Help title="Como prioridade e peso funcionam (com exemplo)">
      <p><b>Prioridade da campanha</b> (1 a 5) só atua no <i>rodízio por prioridade e peso</i>: a faixa mais alta presente entre as campanhas elegíveis daquela posição recebe a parcela definida em Distribuição e rodízio (padrão 85%); as demais faixas dividem o restante em proporção ao seu nível. Nos rodízios equilibrado e por peso, a prioridade é ignorada. Não é a prioridade da <i>posição</i> (1 a 100, em Posições).</p>
      <p><b>Peso</b> (1 a 100) divide as oportunidades entre campanhas da mesma faixa (ou entre todas, no rodízio por peso). No rodízio equilibrado é ignorado.</p>
      <p><b>Exemplo</b> (prioridade e peso, parcela 85%): A (prioridade 5, peso 1), B (prioridade 5, peso 3) e C (prioridade 3, peso 1). A faixa 5 recebe 85% das oportunidades, divididas 1:3 — A ≈ 21%, B ≈ 64% — e C recebe os 15% restantes. Se só C estivesse elegível, ficaria com 100%.</p>
      <p><b>Oportunidade ≠ impressão.</b> Esses números são proporções de <i>oportunidades de seleção</i> (o sorteio feito quando a página carrega). Uma impressão só é registrada quando ao menos 50% do anúncio fica visível por 1 segundo. Nada aqui é garantia de impressões.</p>
    </Help>
  )
}

function CampaignModal({ item, advertisers, positions, canEdit, onClose, onChanged }) {
  const toast = useToast()
  const { can } = useAdmin()
  const [saved, setSaved] = useState(item)
  const [form, setForm] = useState(() => (item ? { ...item, advertiser: item.advertiser ?? '', starts_at: toLocalInput(item.starts_at), ends_at: toLocalInput(item.ends_at) } : EMPTY_CAMPAIGN))
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [creatives, setCreatives] = useState([])
  const [editing, setEditing] = useState(null)
  const set = (name, value) => setForm(current => ({ ...current, [name]: value }))
  const toggle = (name, value) => set(name, form[name].includes(value) ? form[name].filter(v => v !== value) : [...form[name], value])
  const loadCreatives = useCallback(() => (saved?.id ? api.get(`/ad-creatives/?campaign=${saved.id}`).then(setCreatives) : undefined), [saved?.id])
  useEffect(() => { loadCreatives() }, [loadCreatives])
  const requiresAdvertiser = needsAdvertiser(form.kind)
  const submit = async event => {
    event.preventDefault(); setBusy(true); setErrors({})
    if (!form.name.trim()) { setErrors({ name: 'Informe o nome da campanha.' }); setBusy(false); return }
    if (requiresAdvertiser && !form.advertiser) { setErrors({ advertiser: 'Este tipo de campanha exige um anunciante. Selecione-o ou escolha um tipo próprio (Produto próprio, Institucional…).' }); setBusy(false); return }
    const body = { ...form, advertiser: form.advertiser || null, starts_at: fromLocalInput(form.starts_at), ends_at: fromLocalInput(form.ends_at), priority: Number(form.priority), weight: Number(form.weight) }
    try {
      const result = saved?.id ? await api.patch(`/ad-campaigns/${saved.id}/`, body) : await api.post('/ad-campaigns/', body)
      setSaved(result); setForm(f => ({ ...f, state: result.state })); onChanged(); toast(saved?.id ? 'Campanha atualizada.' : 'Campanha criada. Agora cadastre as peças.')
    } catch (error) { setErrors(errs(error)); if (!Object.keys(errs(error)).length) toast(error.message, 'error') } finally { setBusy(false) }
  }
  const effective = saved ? EFFECTIVE[saved.effective_state] : null
  const groups = useMemo(() => { const map = new Map(); positions.forEach(p => { const page = moduleOf(p.key)[1]; map.set(page, [...(map.get(page) || []), p]) }); return [...map.entries()] }, [positions])
  return (
    <Modal title={saved?.id ? `Campanha · ${saved.name}` : 'Nova campanha'} onClose={onClose} size="lg"
      footer={<><button type="button" className="adm-btn adm-btn-ghost" onClick={onClose}>Cancelar</button>{canEdit && <button type="submit" form="cp-form" className="adm-btn adm-btn-primary" disabled={busy}><Save size={16} aria-hidden="true" /> {busy ? 'Salvando…' : saved?.id ? 'Salvar campanha' : 'Criar campanha'}</button>}</>}>
      <form id="cp-form" onSubmit={submit} noValidate>
        <RequiredNote />
        {effective && <p><Badge tone={effective[1]}>{effective[0]}</Badge> <small className="adm-muted">Situação efetiva (considera as datas). Uma campanha ativa fora do período não é exibida.</small></p>}
        <div className="adm-grid-2">
          <Field label={<>Nome da campanha<Req /></>} htmlFor="cp-name" error={errors.name}><input id="cp-name" value={form.name} onChange={e => set('name', e.target.value)} maxLength={160} aria-required="true" /></Field>
          <Field label={<>Tipo<Req /></>} htmlFor="cp-kind" error={errors.kind} hint={requiresAdvertiser ? 'Este tipo exige um anunciante cadastrado.' : 'Este tipo admite campanha própria, sem anunciante.'}><select id="cp-kind" value={form.kind} onChange={e => set('kind', e.target.value)}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}{needsAdvertiser(k) ? '' : ' (pode ser própria)'}</option>)}</select></Field>
          <Field label={requiresAdvertiser ? <>Anunciante<Req /></> : 'Anunciante'} htmlFor="cp-adv" error={errors.advertiser} hint={requiresAdvertiser && !form.advertiser ? 'Selecione o anunciante (cadastre-o na aba Anunciantes, se ainda não existir).' : undefined}><select id="cp-adv" value={form.advertiser} onChange={e => set('advertiser', e.target.value)} aria-required={requiresAdvertiser || undefined}><option value="">{requiresAdvertiser ? 'Selecione o anunciante…' : 'Sem anunciante (própria)'}</option>{advertisers.map(a => <option key={a.id} value={a.id}>{a.trade_name || a.name}{a.active ? '' : ' (inativo)'}</option>)}</select></Field>
          <Field label="Situação manual" htmlFor="cp-state" error={errors.state} hint="Ativar exige ao menos uma peça ativa e um local de exibição."><select id="cp-state" value={form.state} onChange={e => set('state', e.target.value)}>{Object.entries(STATES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Início" htmlFor="cp-start" error={errors.starts_at} hint="Vazio: sem data de início. Fuso: Brasília."><input id="cp-start" type="datetime-local" value={form.starts_at} onChange={e => set('starts_at', e.target.value)} /></Field>
          <Field label="Encerramento" htmlFor="cp-end" error={errors.ends_at} hint="Vazio: campanha permanente. O encerramento é automático."><input id="cp-end" type="datetime-local" value={form.ends_at} onChange={e => set('ends_at', e.target.value)} /></Field>
          <Field label="Prioridade da campanha (1 a 5)" htmlFor="cp-prio" error={errors.priority} hint="Define a faixa no rodízio por prioridade. Não é o peso nem a prioridade da posição."><input id="cp-prio" type="number" min={1} max={5} value={form.priority} onChange={e => set('priority', e.target.value)} /></Field>
          <Field label="Peso (1 a 100)" htmlFor="cp-weight" error={errors.weight} hint="Proporção relativa de seleção entre campanhas elegíveis. Não garante impressões."><input id="cp-weight" type="number" min={1} max={100} value={form.weight} onChange={e => set('weight', e.target.value)} /></Field>
        </div>
        <PriorityHelp />
        <Field label="Descrição administrativa" htmlFor="cp-desc" error={errors.description}><textarea id="cp-desc" rows={2} value={form.description} onChange={e => set('description', e.target.value)} /></Field>
        <fieldset className="adm-fieldset"><legend>Dispositivos de exibição</legend>
          <p className="adm-muted">Em quais dispositivos esta campanha pode aparecer. A classificação usa a largura da janela (celular até 600 px · tablet 601 a 1100 px · computador acima de 1100 px).</p>
          <div className="adm-chips-check" role="group" aria-label="Dispositivos autorizados">{[['show_desktop', DEVICE_LABEL.desktop], ['show_tablet', DEVICE_LABEL.tablet], ['show_mobile', DEVICE_LABEL.mobile]].map(([name, label]) => <label key={name} className="adm-check"><input type="checkbox" checked={form[name]} onChange={e => set(name, e.target.checked)} /> {label}</label>)}</div>
          {errors.show_desktop && <p className="adm-field-error">{errors.show_desktop}</p>}
        </fieldset>
        <fieldset className="adm-fieldset"><legend>Módulos e posições</legend>
          <label className="adm-check"><input type="checkbox" checked={form.everywhere} onChange={e => set('everywhere', e.target.checked)} /> Exibir em todo o portal <small className="adm-muted">(todas as posições públicas ativas e compatíveis; a decisão de cada posição continua valendo)</small></label>
          <div className="adm-chips-check" role="group" aria-label="Módulos autorizados">{Object.entries(MODULES).map(([key, label]) => <label key={key} className="adm-check"><input type="checkbox" checked={form.modules.includes(key)} onChange={() => toggle('modules', key)} disabled={form.everywhere} /> {label}</label>)}</div>
          <details><summary>Posições individuais ({form.placements.length} selecionadas)</summary>
            {groups.map(([page, list]) => <div key={page} className="adm-ad-pos"><b>{page}</b><div className="adm-chips-check">{list.map(p => <label key={p.id} className="adm-check" title={p.key}><input type="checkbox" checked={form.placements.includes(p.id)} onChange={() => toggle('placements', p.id)} /> {p.label} <code>{p.key}</code>{p.active ? '' : ' (inativa)'}</label>)}</div></div>)}
          </details>
          {errors.modules && <p className="adm-field-error">{errors.modules}</p>}
        </fieldset>
        <Field label="Observações internas" htmlFor="cp-notes"><textarea id="cp-notes" rows={2} value={form.notes} onChange={e => set('notes', e.target.value)} /></Field>
      </form>
      {saved?.id && (
        <section className="adm-creatives" aria-label="Peças da campanha">
          <header><h3>Peças publicitárias</h3>{canEdit && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setEditing({})}><Plus size={14} aria-hidden="true" /> Nova peça</button>}</header>
          {creatives.length === 0 && <Empty title="Nenhuma peça">Uma campanha precisa de ao menos uma peça ativa para ser ativada.</Empty>}
          <ul>{creatives.map(c => <li key={c.id}><img src={(c.images.desktop || {}).poster || (c.images.desktop || {}).url} alt="" /><span><b>{c.name}</b><small>peso {c.weight} · {c.target_url}{c.images.desktop?.animated ? ' · animada' : ''}{c.cta_enabled ? ` · botão “${c.cta_text}”` : ''}{c.effect !== 'none' ? ' · efeito' : ''}</small></span><Badge tone={c.active ? 'green' : 'neutral'}>{c.active ? 'Ativa' : 'Inativa'}</Badge>{canEdit && <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setEditing(c)}><Pencil size={14} aria-hidden="true" /> Editar</button>}</li>)}</ul>
        </section>
      )}
      {editing && <AdCreativeModal campaign={saved} creative={editing.id ? editing : null} canEdit={canEdit} canUpload={can('articles.add_adcreative')} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); loadCreatives(); onChanged() }} />}
    </Modal>
  )
}

function CampaignList({ canEdit }) {
  const [filter, setFilter] = useState({ state: '', q: '' })
  const search = useDebounced(filter.q)
  const list = useAdminList('/ad-campaigns/', { q: search.trim(), effective: filter.state }, PAGE_OPTIONS)
  const [editing, setEditing] = useState(null)
  const toast = useToast()
  const setState = async (campaign, state) => { try { await api.patch(`/ad-campaigns/${campaign.id}/`, { state }); toast(`Campanha ${STATES[state].toLowerCase()}.`); list.reload() } catch (error) { toast(error.message, 'error') } }
  const filtered = Boolean(search.trim() || filter.state)
  return (
    <Card title="Campanhas" actions={canEdit && <button className="adm-btn adm-btn-primary" onClick={() => setEditing({})}><Plus size={16} aria-hidden="true" /> Nova campanha</button>}>
      <Notice>Campanhas novas começam como rascunho. Nenhuma campanha é exibida ao público até ser ativada por você, com peças e locais definidos.</Notice>
      <div className="adm-ad-filters">
        <Field label="Pesquisar" htmlFor="cp-q"><input id="cp-q" type="search" value={filter.q} maxLength={100} onChange={e => setFilter(f => ({ ...f, q: e.target.value }))} placeholder="Campanha ou anunciante" /></Field>
        <Field label="Situação efetiva" htmlFor="cp-st"><select id="cp-st" value={filter.state} onChange={e => setFilter(f => ({ ...f, state: e.target.value }))}><option value="">Todas</option>{Object.entries(EFFECTIVE).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</select></Field>
      </div>
      <ListState list={list} empty={filtered ? <Empty title="Nenhum resultado">Nenhuma campanha corresponde à pesquisa ou ao filtro.</Empty> : <Empty title="Nenhuma campanha cadastrada">Crie a primeira campanha para começar a distribuir publicidade própria.</Empty>}>
        <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Campanha</th><th>Período</th><th>Prioridade · peso</th><th>Peças</th><th>Situação</th><th /></tr></thead><tbody>
          {list.rows.map(c => { const [label, tone] = EFFECTIVE[c.effective_state]; return (
            <tr key={c.id}><td data-label="Campanha"><span><b>{c.name}</b><small className="adm-cell-sub">{c.advertiser_name || 'Sem anunciante'} · {KINDS[c.kind]}</small></span></td><td data-label="Período">{fmtDateTime(c.starts_at)} → {c.ends_at ? fmtDateTime(c.ends_at) : 'permanente'}</td><td data-label="Prioridade · peso">{c.priority} · {c.weight}</td><td data-label="Peças">{c.creatives_count.active}/{c.creatives_count.total}</td><td data-label="Situação"><Badge tone={tone}>{label}</Badge></td>
              <td className="adm-row-actions">{canEdit && <><button className="adm-btn adm-btn-ghost" onClick={() => setEditing(c)}><Pencil size={14} aria-hidden="true" /> Editar</button>
                {c.state === 'active' ? <button className="adm-btn adm-btn-ghost" onClick={() => setState(c, 'paused')}>Pausar</button> : c.state === 'paused' ? <button className="adm-btn adm-btn-ghost" onClick={() => setState(c, 'active')}>Reativar</button> : null}
                {c.state !== 'archived' ? <button className="adm-btn adm-btn-danger-ghost" onClick={() => setState(c, 'archived')}>Arquivar</button> : <button className="adm-btn adm-btn-ghost" onClick={() => setState(c, 'draft')}>Desarquivar</button>}</>}</td></tr>) })}
        </tbody></table></div>
      </ListState>
      {list.count > 0 && <Pagination list={list} noun={['campanha', 'campanhas']} edges />}
      {editing && <CampaignEditor item={editing.id ? editing : null} canEdit={canEdit} onClose={() => setEditing(null)} onChanged={list.reload} />}
    </Card>
  )
}

/** Os seletores (anunciantes e posições) só são carregados quando o formulário da campanha é aberto. */
function CampaignEditor(props) {
  const advertisers = useLoad('/ad-advertisers/choices/')
  const positions = useLoad('/ads/')
  const failed = [advertisers, positions].find(load => load.status === 'error')
  if (failed || !advertisers.data || !positions.data) return <Modal title="Campanha" onClose={props.onClose}>{failed ? <Failure error={failed.error} onRetry={() => { advertisers.reload(); positions.reload() }} /> : <Loading />}</Modal>
  return <CampaignModal {...props} advertisers={advertisers.data} positions={positions.data} />
}

function Campaigns({ canEdit }) {
  const [view, setView] = useState('campaigns')
  const { can } = useAdmin()
  return (
    <>
      <div className="adm-tabs adm-subtabs" role="tablist">{[['campaigns', 'Campanhas'], ['advertisers', 'Anunciantes']].map(([key, label]) => <button key={key} role="tab" aria-selected={view === key} className={view === key ? 'is-active' : ''} onClick={() => setView(key)}>{label}</button>)}</div>
      {view === 'advertisers' ? <Advertisers canEdit={can('articles.change_advertiser')} /> : <CampaignList canEdit={canEdit} />}
    </>
  )
}

/* ---------------------------------------------------------------- Distribuição e rodízio / Configurações */
function Rotation({ canEdit }) {
  const { data, error, status, reload } = useLoad('/ad-settings/')
  const toast = useToast()
  const [form, setForm] = useState(null)
  const [errors, setErrors] = useState({})
  useEffect(() => { if (data) setForm({ strategy: data.strategy, priority_share: data.priority_share, reserve_empty: data.reserve_empty, metrics_enabled: data.metrics_enabled }) }, [data])
  if (status === 'error') return <Failure error={error} onRetry={reload} />
  if (!form) return <Loading />
  const save = async event => {
    event.preventDefault(); setErrors({})
    try { await api.patch('/ad-settings/', { ...form, priority_share: Number(form.priority_share) }); toast('Rodízio salvo.'); reload() } catch (e) { setErrors(errs(e)); if (!Object.keys(errs(e)).length) toast(e.message, 'error') }
  }
  const share = Number(form.priority_share) || 0
  return (
    <form onSubmit={save} noValidate>
      <Card title="Estratégia do rodízio">
        <div className="adm-strategies" role="radiogroup" aria-label="Estratégia do rodízio">
          {data.strategies.map(({ value, label }) => (
            <label key={value} className={`adm-radio-card${form.strategy === value ? ' is-selected' : ''}`}><input type="radio" name="strategy" checked={form.strategy === value} onChange={() => setForm(f => ({ ...f, strategy: value }))} disabled={!canEdit} /><span><b>{label}</b><small>{STRATEGY_TEXT[value]}</small></span></label>
          ))}
        </div>
        {form.strategy === 'priority' && (
          <div className="adm-sharebox">
            <Field label="Parcela da faixa de maior prioridade (%)" htmlFor="rot-share" error={errors.priority_share} hint="Use um número inteiro de 1 a 99.">
              <input id="rot-share" type="number" min={1} max={99} value={form.priority_share} onChange={e => setForm(f => ({ ...f, priority_share: e.target.value }))} disabled={!canEdit} />
            </Field>
            <ShareBar share={share} />
            <p className="adm-muted">Representa <b>oportunidades de seleção</b>, não impressões garantidas. {share}% das oportunidades vão para a faixa de prioridade mais alta <i>presente</i> entre as campanhas elegíveis; {100 - share}% são divididos entre as demais faixas, em proporção ao nível. Se apenas uma faixa tiver campanhas elegíveis, ela recebe 100% — a faixa vazia não desperdiça oportunidades.</p>
          </div>
        )}
        <Notice>Pesos e percentuais são proporções de <b>oportunidades de seleção</b>, não garantias de impressões. A peça é escolhida uma vez por navegação (sem cookies nem perfil do leitor), permanece a mesma enquanto a página está aberta e não troca por temporizador. A mesma campanha aparece no máximo 2 vezes por página, nunca em posições seguidas; com poucas campanhas, aparecem menos anúncios.</Notice>
      </Card>
      <Card title="Posições sem campanha e métricas">
        <label className="adm-check"><input type="checkbox" checked={form.reserve_empty} onChange={e => setForm(f => ({ ...f, reserve_empty: e.target.checked }))} disabled={!canEdit} /> Reservar espaço (“Publicidade · Espaço reservado”) quando não há campanha elegível</label>
        <div className="adm-modes">
          <div className={form.reserve_empty ? 'is-current' : ''}><b>Com reserva</b><p>Exibe uma indicação de “Espaço reservado” para visualizar a diagramação do portal, mesmo sem campanha elegível. Indicada para homologação e ajustes de layout.</p></div>
          <div className={!form.reserve_empty ? 'is-current' : ''}><b>Sem reserva</b><p>Oculta as posições sem campanha elegível, evitando espaços vazios para o leitor. Nada é reservado nem carregado nelas.</p></div>
        </div>
        <label className="adm-check"><input type="checkbox" checked={form.metrics_enabled} onChange={e => setForm(f => ({ ...f, metrics_enabled: e.target.checked }))} disabled={!canEdit} /> Registrar estatísticas próprias (impressões visíveis e cliques, agregadas por dia, sem dados pessoais)</label>
      </Card>
      {canEdit && <div className="adm-form-actions"><button className="adm-btn adm-btn-primary"><Save size={16} aria-hidden="true" /> Salvar rodízio</button></div>}
    </form>
  )
}

function DeviceCard({ device, row, saved, onChange, canEdit, errors }) {
  const num = (name, label, hint, props = {}) => <Field label={label} htmlFor={`ia-${device}-${name}`} hint={hint}><input id={`ia-${device}-${name}`} type="number" min={1} value={row[name] ?? ''} onChange={e => onChange(name === 'max_ads' && e.target.value === '' ? Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'max_ads')) : { ...row, [name]: e.target.value === '' ? '' : Number(e.target.value) })} disabled={!canEdit || !row.enabled} {...props} /></Field>
  return (
    <Card title={DEVICE_LABEL[device]} className="adm-device-card">
      <label className="adm-check"><input type="checkbox" checked={row.enabled} onChange={e => onChange({ ...row, enabled: e.target.checked })} disabled={!canEdit} /> Publicidade interna ativada</label>
      {num('first', 'Primeiro anúncio (palavras)', 'Mínimo de palavras para o 1º anúncio.')}
      {num('gap', 'Intervalo (palavras)', 'Palavras entre um anúncio e o seguinte.')}
      {num('max', 'Máximo de blocos publicitários', 'Interrupções do texto (1 a 12): limite superior, nunca obrigação.')}
      {num('max_ads', 'Máximo de anúncios individuais', `Vazio: igual ao máximo de blocos (${row.max}). Blocos de 2 ou 3 peças contam peça a peça; nunca ultrapassam este limite.`, { placeholder: String(row.max) })}
      {saved && <small className="adm-muted">Salvo: {saved.enabled ? `${saved.first} / ${saved.gap} / ${saved.max}${saved.max_ads ? ` / ${saved.max_ads}` : ''}` : 'desativada'}</small>}
      {errors && <p className="adm-field-error">{errors}</p>}
    </Card>
  )
}

function Simulator({ config }) {
  const [words, setWords] = useState(1390)
  const [article, setArticle] = useState('')
  const [articles, setArticles] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { api.get('/articles/?status=published&page_size=100').then(data => setArticles(data.results ?? data)).catch(() => {}) }, [])
  const key = JSON.stringify(config)
  useEffect(() => {
    const body = { inarticle: config, ...(article ? { article: Number(article) } : { words: Number(words) }) }
    const timer = setTimeout(() => api.post('/ad-settings/simulate/', body).then(data => { setResult(data); setError('') }, e => { setResult(null); setError(e.message) }), 350)
    return () => clearTimeout(timer)
  }, [key, words, article]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card title="Simulador de distribuição">
      <p className="adm-muted">Usa os valores preenchidos acima, mesmo antes de salvar. Não faz solicitações a redes publicitárias, não gera impressões nem cliques e não altera artigos.</p>
      <div className="adm-grid-2">
        <Field label="Palavras do artigo" htmlFor="sim-words"><input id="sim-words" type="number" min={0} value={words} onChange={e => { setArticle(''); setWords(e.target.value) }} /></Field>
        <Field label="Ou escolha um artigo publicado" htmlFor="sim-art" hint="Usa a contagem editorial efetiva (sem tags e sem referências finais)."><select id="sim-art" value={article} onChange={e => setArticle(e.target.value)}><option value="">— digitar quantidade —</option>{articles.map(a => <option key={a.id} value={a.id}>{a.title}</option>)}</select></Field>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {result && (
        <>
          <p><b>{fmtNumber(result.words)} palavras</b>{result.article ? ` · ${result.article}` : ''}</p>
          <ul className="adm-sim-legend" aria-label="Legenda do simulador"><li><CheckCircle2 size={14} aria-hidden="true" /> ponto de inserção alcançado</li><li><Circle size={14} aria-hidden="true" /> ainda não alcançado</li><li><Ban size={14} aria-hidden="true" /> publicidade desativada</li></ul>
          <div className="adm-sim">{Object.entries(DEVICE_LABEL).map(([device, label]) => { const r = result.result[device]; return (
            <div key={device} className={`adm-sim-col${r.enabled ? '' : ' is-off'}`}><b>{label}</b>
              {r.enabled ? <><span className="adm-sim-n">{r.limit}</span><small>até {r.limit} bloco{r.limit === 1 ? '' : 's'} publicitário{r.limit === 1 ? '' : 's'} · limite máximo {r.thresholds.length}{r.individual_budget ? ` · até ${r.individual_budget} anúncios individuais` : ''}</small>
                <ol>{r.thresholds.map((t, i) => <li key={i} className={i < r.limit ? 'is-on' : 'is-off'}>{i < r.limit ? <CheckCircle2 size={13} aria-label="alcançado" /> : <Circle size={13} aria-label="não alcançado" />} {fmtNumber(t)} palavras</li>)}</ol></>
                : <><span className="adm-sim-n"><Ban size={26} aria-hidden="true" /></span><small>Publicidade interna desativada neste dispositivo</small></>}
            </div>) })}</div>
          <p className="adm-muted">{result.note} A previsão matemática mostra o <b>teto</b> de oportunidades: não representa necessariamente a quantidade de anúncios exibidos, que depende das posições ativas, das campanhas elegíveis, dos pontos adequados de inserção e da largura disponível.</p>
        </>
      )}
    </Card>
  )
}

function Settings({ canEdit }) {
  const { data, error, status, reload } = useLoad('/ad-settings/')
  const toast = useToast()
  const [config, setConfig] = useState(null)
  const [errors, setErrors] = useState('')
  const [confirm, setConfirm] = useState(false)
  useEffect(() => { if (data) setConfig(data.inarticle) }, [data])
  if (status === 'error') return <Failure error={error} onRetry={reload} />
  if (!config) return <Loading />
  const dirty = JSON.stringify(config) !== JSON.stringify(data.inarticle)
  const bp = data.breakpoints
  const save = async () => { setErrors(''); try { await api.patch('/ad-settings/', { inarticle: config }); toast('Configurações salvas.'); reload() } catch (e) { setErrors(e.data?.inarticle || e.message); toast(e.data?.inarticle || e.message, 'error') } }
  const restore = async () => { try { await api.post('/ad-settings/restore/'); toast('Valores padrão restaurados e salvos. Campanhas e posições não foram alteradas.'); setConfirm(false); reload() } catch (e) { toast(e.message, 'error') } }
  const summary = row => (row.enabled ? `${row.first} / ${row.gap} palavras · até ${row.max} blocos${row.max_ads ? ` · ${row.max_ads} anúncios` : ''}` : 'desativada')
  return (
    <>
      <Card title="Publicidade interna dos artigos">
        <p className="adm-muted">Cada dispositivo tem configuração própria (o tablet não herda do computador). Os valores são <b>limites máximos</b>: a quantidade efetiva depende das posições ativas (article-02 a article-12), das campanhas elegíveis e de pontos adequados entre blocos completos. Desativar um dispositivo aqui não desativa os demais nem outras posições. <b>Bloco</b> = uma interrupção do texto; <b>anúncio individual</b> = cada peça exibida dentro do bloco.</p>
        <div className="adm-device-grid">{Object.keys(DEVICE_LABEL).map(device => <DeviceCard key={device} device={device} row={config[device]} saved={dirty ? data.inarticle[device] : null} canEdit={canEdit} errors={errors} onChange={row => setConfig(c => ({ ...c, [device]: row }))} />)}</div>
        {canEdit && <div className="adm-form-actions"><button type="button" className="adm-btn adm-btn-ghost" onClick={() => setConfig(data.inarticle)} disabled={!dirty}><Undo2 size={16} aria-hidden="true" /> Descartar alterações</button><button type="button" className="adm-btn adm-btn-ghost" onClick={() => setConfirm(true)}><RotateCcw size={16} aria-hidden="true" /> Restaurar valores padrão…</button><button type="button" className="adm-btn adm-btn-primary" onClick={save} disabled={!dirty}><Save size={16} aria-hidden="true" /> Salvar configurações</button></div>}
        {canEdit && <p className="adm-muted"><b>Descartar alterações</b> só desfaz o que está no formulário (nada foi salvo). <b>Restaurar valores padrão</b> substitui as configurações salvas pelos padrões do sistema, de imediato e com confirmação.</p>}
      </Card>
      <Card title="Como o sistema classifica os dispositivos">
        <table className="adm-table adm-bptable"><thead><tr><th>Dispositivo</th><th>Largura da janela de visualização</th></tr></thead><tbody>
          <tr><td>{DEVICE_LABEL.mobile}</td><td>até {bp.mobile_max} px</td></tr>
          <tr><td>{DEVICE_LABEL.tablet}</td><td>de {bp.mobile_max + 1} a {bp.tablet_max} px</td></tr>
          <tr><td>{DEVICE_LABEL.desktop}</td><td>acima de {bp.tablet_max} px</td></tr>
        </tbody></table>
        <p className="adm-muted">A classificação usa a <b>largura da janela do navegador</b> (viewport), e não o equipamento físico: um tablet em paisagem com 1366 px conta como computador, e uma janela estreita num computador conta como tablet ou celular. Nunca se usa o tipo de navegador. Esses limites são os mesmos do restante do portal.</p>
      </Card>
      <Simulator config={config} />
      {confirm && (
        <ConfirmDialog title="Restaurar valores padrão?" confirmLabel="Restaurar e salvar" tone="danger" onConfirm={restore} onCancel={() => setConfirm(false)}>
          <p>Serão <b>substituídas e salvas imediatamente</b> as configurações da publicidade interna dos artigos:</p>
          <table className="adm-table adm-restore"><thead><tr><th>Dispositivo</th><th>Agora</th><th>Padrão</th></tr></thead><tbody>
            {Object.keys(DEVICE_LABEL).map(device => <tr key={device}><td>{DEVICE_LABEL[device]}</td><td>{summary(data.inarticle[device])}</td><td>{summary(data.defaults[device])}</td></tr>)}
          </tbody></table>
          <p>Não serão alterados: campanhas, anunciantes, peças, posições, estratégia do rodízio, reserva de espaços e métricas. Para apenas desfazer o que está no formulário sem salvar, cancele e use “Descartar alterações”.</p>
        </ConfirmDialog>
      )}
    </>
  )
}

/* ---------------------------------------------------------------- Página */
const TABS = [['overview', 'Visão geral'], ['campaigns', 'Campanhas publicitárias'], ['positions', 'Posições publicitárias'], ['rotation', 'Distribuição e rodízio'], ['settings', 'Configurações']]

export function AdsPage() {
  const { can } = useAdmin()
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get('aba') || 'overview')
  const choose = key => { setTab(key); const url = new URL(window.location.href); url.searchParams.set('aba', key); window.history.replaceState(null, '', url) }
  const visible = TABS.filter(([key]) => ({ overview: can('articles.view_admetricdaily'), campaigns: can('articles.view_adcampaign'), positions: true, rotation: can('articles.view_adsettings'), settings: can('articles.view_adsettings') }[key]))
  const current = visible.some(([key]) => key === tab) ? tab : visible[0][0]
  return (
    <>
      <PageHeader title="Publicidade" subtitle="Campanhas próprias, posições, rodízio e desempenho. Estatísticas próprias do portal, sem integração com redes de anúncios." />
      <div className="adm-tabs" role="tablist" aria-label="Áreas da publicidade">{visible.map(([key, label]) => <button key={key} role="tab" type="button" aria-selected={current === key} className={current === key ? 'is-active' : ''} onClick={() => choose(key)}>{label}</button>)}</div>
      {current === 'overview' && <Overview />}
      {current === 'campaigns' && <Campaigns canEdit={can('articles.change_adcampaign')} />}
      {current === 'positions' && <AdPlacementsPage embedded />}
      {current === 'rotation' && <Rotation canEdit={can('articles.change_adsettings')} />}
      {current === 'settings' && <Settings canEdit={can('articles.change_adsettings')} />}
    </>
  )
}

export { individualBudget }
