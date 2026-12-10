import { useLayoutEffect, useRef } from 'react'
import { fitCount } from '../../lib/adLayout'
import { COMPOSITION_MODES, DEVICE_LABEL, MAX_COLUMNS, PLACEMENT_KIND_LABEL, standardSize } from '../../lib/adFormats'
import { nextPhoneValue } from '../../lib/phone'

/** Ajuda contextual acessível: recolhida por padrão, abre com Enter/Espaço e não depende de passar o mouse. */
export function Help({ title, children }) {
  return <details className="adm-help"><summary>{title}</summary><div className="adm-help-body">{children}</div></details>
}

/** Campo de telefone com máscara automática: aceita só números, colagem com ou sem formatação e preserva o cursor. */
export function PhoneInput({ value, onChange, ...props }) {
  const ref = useRef(null)
  const caret = useRef(null)
  useLayoutEffect(() => {
    if (caret.current !== null && ref.current) { ref.current.setSelectionRange(caret.current, caret.current); caret.current = null }
  })
  const handle = event => {
    const next = nextPhoneValue(value || '', event.target.value, event.target.selectionStart ?? event.target.value.length)
    caret.current = next.caret
    onChange(next.value)
  }
  return <input ref={ref} type="tel" inputMode="tel" autoComplete="tel" value={value || ''} onChange={handle} {...props} />
}

/** Marca de campo obrigatório + legenda (as marcas seguem as regras reais do servidor). */
export const Req = () => <><span className="adm-req" aria-hidden="true"> *</span><span className="adm-sr"> (obrigatório)</span></>
export const RequiredNote = () => <p className="adm-required-note"><span className="adm-req" aria-hidden="true">*</span> Campo obrigatório. Os demais são opcionais.</p>

/** Esquema simplificado da página mostrando ONDE a posição aparece (aproximado; não é uma captura da página real). */
export function LocationDiagram({ kind, side = 'right', compact = false }) {
  const hi = 'var(--gold-dark,#9b711d)'
  const line = (y, w = 40, x = 8) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height="2.5" rx="1.2" fill="#cfc6b3" />
  const lines = (from, count, w = 40, x = 8) => Array.from({ length: count }, (_, i) => line(from + i * 5, i % 3 === 2 ? w * 0.6 : w, x))
  const mark = (x, y, w, h) => <rect x={x} y={y} width={w} height={h} rx="1.5" fill={hi} opacity=".9" />
  let body
  if (kind === 'sidebar') {
    const left = side === 'left'
    body = <>{lines(18, 6, 28, left ? 20 : 6)}{mark(left ? 6 : 38, 18, 10, 26)}</>
  } else if (kind === 'between-paragraphs') {
    body = <>{lines(16, 3, 44)}{mark(8, 32, 44, 7)}{lines(42, 3, 44)}</>
  } else if (kind === 'between-cards') {
    body = <>{[0, 1].map(r => [0, 1, 2].map(c => <rect key={`${r}${c}`} x={6 + c * 16} y={15 + r * 18} width="13" height="13" rx="1.5" fill="#e4dccb" />))}{mark(6, 28, 45, 4)}</>
  } else if (kind === 'top') {
    body = <>{mark(6, 14, 48, 6)}{lines(24, 5, 44)}</>
  } else if (kind === 'bottom') {
    body = <>{lines(14, 5, 44)}{mark(6, 40, 48, 6)}</>
  } else {
    body = <>{lines(14, 2, 44)}{mark(6, 26, 48, 6)}{lines(36, 3, 44)}</>
  }
  return (
    <svg className={`adm-locdiag${compact ? ' is-compact' : ''}`} viewBox="0 0 60 52" role="img" aria-label={`Esquema aproximado: ${PLACEMENT_KIND_LABEL[kind]}`}>
      <rect x="1" y="1" width="58" height="50" rx="3" fill="#fff" stroke="#d8cfbd" />
      <rect x="1" y="1" width="58" height="7" rx="3" fill="#ece5d6" />
      {body}
    </svg>
  )
}

const DEVICE_VIEWPORT = { desktop: 1200, tablet: 768, mobile: 360 } // larguras ilustrativas, só para a proporção da prévia
const FRAME = 150

/** Prévia proporcional por dispositivo: peça (tamanho nominal) × espaço reservado na página. Valores vêm do formulário, nada é inventado. */
export function DimensionPreview({ dims }) {
  return (
    <div className="adm-dimprev" aria-label="Prévia proporcional das dimensões por dispositivo">
      {Object.entries(dims).map(([device, info]) => {
        const scale = FRAME / DEVICE_VIEWPORT[device]
        const reservedW = info.reserved.w ? Math.min(FRAME, info.reserved.w * scale) : FRAME
        const reservedH = Math.min(90, Math.max(4, info.reserved.h * scale * (device === 'desktop' ? 1 : 1)))
        const nominalW = info.nominal ? Math.min(reservedW, info.nominal.w * scale) : null
        const nominalH = info.nominal ? Math.min(reservedH, info.nominal.h * scale) : null
        return (
          <figure key={device} className={info.shown ? '' : 'is-off'}>
            <figcaption><b>{DEVICE_LABEL[device]}</b></figcaption>
            <div className="adm-dimprev-frame" style={{ width: FRAME, height: 96 }}>
              {info.shown ? (
                <div className="adm-dimprev-reserved" style={{ width: reservedW, height: reservedH }}>
                  {info.nominal && <div className="adm-dimprev-piece" style={{ width: nominalW, height: nominalH }} />}
                </div>
              ) : <span>Não exibido</span>}
            </div>
            <small>
              {info.shown ? <>Reservado: {info.reserved.w ? `${info.reserved.w} px` : 'largura disponível'} × {info.reserved.h} px<br />
                {info.nominal ? `Peça nominal: ${info.nominal.w} × ${info.nominal.h} px${info.adaptive ? ' (reduzida à largura da tela)' : ''}` : 'Peça: dimensões livres / adaptáveis'}</> : 'Posição desativada neste dispositivo'}
            </small>
          </figure>
        )
      })}
    </div>
  )
}

/** Esquema da composição por dispositivo: quantas peças lado a lado a configuração permite (a largura real do contêiner decide no site). */
export function CompositionPreview({ composition, format }) {
  const size = standardSize(format)
  return (
    <div className="adm-compprev" aria-label="Prévia da composição por dispositivo">
      {Object.keys(DEVICE_LABEL).map(device => {
        const row = composition?.[device] || { mode: 'single', allowed: [1] }
        const allowed = row.mode === 'double' ? [2] : row.mode === 'triple' ? [3] : row.mode === 'auto' && row.allowed?.length ? row.allowed : [1] // tolera composições gravadas sem `allowed`
        return (
          <figure key={device}>
            <figcaption><b>{DEVICE_LABEL[device]}</b></figcaption>
            {[...new Set(allowed)].sort().map(n => <div key={n} className="adm-compprev-row" aria-label={`${n} anúncio${n > 1 ? 's' : ''} lado a lado`}>{Array.from({ length: n }, (_, i) => <span key={i} style={{ aspectRatio: size ? `${size.w} / ${size.h}` : '300 / 250' }} />)}</div>)}
            <small>{row.mode === 'single' ? 'Anúncio único' : row.mode === 'auto' ? `Variável: ${allowed.join(', ')} por bloco` : `${allowed[0] === 2 ? 'Dupla' : 'Tripla'}`}</small>
          </figure>
        )
      })}
    </div>
  )
}

/** Percentual de maior prioridade: representação das OPORTUNIDADES de seleção (não de impressões garantidas). */
export function ShareBar({ share }) {
  const top = Math.min(99, Math.max(1, Number(share) || 0))
  return (
    <div className="adm-sharebar" role="img" aria-label={`${top}% das oportunidades para a faixa de maior prioridade e ${100 - top}% para as demais faixas`}>
      <div className="adm-sharebar-track"><span className="is-top" style={{ width: `${top}%` }}>{top >= 12 ? `${top}%` : ''}</span><span className="is-rest" style={{ width: `${100 - top}%` }}>{100 - top >= 12 ? `${100 - top}%` : ''}</span></div>
      <div className="adm-sharebar-legend"><span><i className="is-top" />{top}% — faixa de maior prioridade</span><span><i className="is-rest" />{100 - top}% — demais faixas</span></div>
    </div>
  )
}

export const compositionDefaults = device => ({ mode: 'single', allowed: [1], cap: MAX_COLUMNS[device] })
export { COMPOSITION_MODES, fitCount }
