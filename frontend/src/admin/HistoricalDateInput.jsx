import { useState } from 'react'

/**
 * Data histórica reutilizável (personagens, eventos, documentos): era a.C./d.C. sem ano zero, mês, dia, precisão,
 * “aproximada” e texto livre opcional. O valor gravado no servidor é o ano com sinal (negativo = a.C.).
 * A validação definitiva é do servidor; aqui só se evita combinação impossível óbvia.
 */
export const PRECISIONS = [
  { value: '', label: 'Desconhecida' },
  { value: 'day', label: 'Dia exato' },
  { value: 'month', label: 'Mês e ano' },
  { value: 'year', label: 'Ano' },
  { value: 'decade', label: 'Década' },
  { value: 'century', label: 'Século' },
]
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

export const dateKeys = prefix => ['year', 'month', 'day', 'precision', 'approx', 'label'].map(key => `${prefix}_${key}`)
export const emptyDate = prefix => ({ [`${prefix}_year`]: null, [`${prefix}_month`]: null, [`${prefix}_day`]: null, [`${prefix}_precision`]: '', [`${prefix}_approx`]: false, [`${prefix}_label`]: '' })

export function HistoricalDateInput({ prefix, label, form, onChange, disabled, errors = {} }) {
  const k = key => `${prefix}_${key}`
  const precision = form[k('precision')] || ''
  const year = form[k('year')]
  const [eraChoice, setEraChoice] = useState(null)
  const era = year ? (year < 0 ? 'bc' : 'ad') : (eraChoice || 'ad')
  const set = (key, value) => onChange(k(key), value)
  const setPrecision = value => {
    set('precision', value)
    if (!value) { set('year', null); set('month', null); set('day', null); set('approx', false) }
    if (!['day', 'month'].includes(value)) set('month', null)
    if (value !== 'day') set('day', null)
  }
  const setYear = raw => {
    const digits = String(raw).replace(/\D/g, '').slice(0, 4)
    if (!digits) { set('year', null); return }
    const abs = Math.max(1, Number(digits)) // não existe ano zero
    set('year', era === 'bc' ? -abs : abs)
  }
  const setEra = value => { setEraChoice(value); if (year) set('year', value === 'bc' ? -Math.abs(year) : Math.abs(year)) }
  const error = [k('year'), k('month'), k('day'), k('precision'), k('label')].map(key => errors[key]).filter(Boolean).join(' ')
  const id = `hd-${prefix}`
  return (
    <fieldset className="adm-hdate" disabled={disabled}>
      <legend>{label}</legend>
      <div className="adm-hdate-row">
        <label><span>Precisão</span><select id={`${id}-precision`} value={precision} onChange={event => setPrecision(event.target.value)}>{PRECISIONS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}</select></label>
        {precision && <>
          <label className="adm-hdate-year"><span>{precision === 'century' ? 'Um ano do século' : precision === 'decade' ? 'Ano inicial da década' : 'Ano'}</span><input inputMode="numeric" value={year ? Math.abs(year) : ''} onChange={event => setYear(event.target.value)} placeholder="ex.: 1483" /></label>
          <label><span>Era</span><select value={era} onChange={event => setEra(event.target.value)}><option value="ad">d.C.</option><option value="bc">a.C.</option></select></label>
          {['day', 'month'].includes(precision) && <label><span>Mês</span><select value={form[k('month')] || ''} onChange={event => set('month', event.target.value ? Number(event.target.value) : null)}><option value="">—</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>}
          {precision === 'day' && <label className="adm-hdate-day"><span>Dia</span><input inputMode="numeric" value={form[k('day')] || ''} onChange={event => { const d = event.target.value.replace(/\D/g, '').slice(0, 2); set('day', d ? Number(d) : null) }} /></label>}
        </>}
      </div>
      {precision && <div className="adm-hdate-row">
        <label className="adm-check"><input type="checkbox" checked={Boolean(form[k('approx')])} onChange={event => set('approx', event.target.checked)} /> Data aproximada (exibe “c.”)</label>
        <label className="adm-hdate-label"><span>Texto livre (opcional)</span><input value={form[k('label')] || ''} maxLength={80} onChange={event => set('label', event.target.value)} placeholder="Substitui o texto gerado" /></label>
      </div>}
      {error && <p className="adm-form-error" role="alert">{error}</p>}
    </fieldset>
  )
}
