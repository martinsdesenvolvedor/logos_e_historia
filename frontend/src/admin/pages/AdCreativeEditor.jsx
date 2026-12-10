import { useRef, useState } from 'react'
import { Film, Library, Save, Upload } from 'lucide-react'
import { request } from '../adminApi'
import { MediaPicker } from '../MediaPicker'
import { CreativeAd } from '../../components/AdCreative'
import { Badge, Field, Modal, Notice, useToast } from '../ui'
import { DEVICE_LABEL } from '../../lib/adFormats'
import {
  CTA_ALIGNS, CTA_DEFAULTS, CTA_EFFECTS, CTA_POSITIONS, CTA_SHAPES, CTA_SIZES, EFFECTS, EFFECT_DEFAULTS, EFFECT_SPEEDS, GOOD_CONTRAST, HEX, MIN_CONTRAST,
  contrastRatio, previewCreative, safeDestination,
} from '../../lib/adCta'
import { Help, Req, RequiredNote } from './adWidgets'

const errs = error => Object.fromEntries(Object.entries(error?.data || {}).map(([key, value]) => [key, Array.isArray(value) ? value.join(' ') : String(value)]))
const kb = bytes => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)
const EMPTY = { name: '', image_desktop: null, image_tablet: null, image_mobile: null, target_url: '', alt_text: '', title: '', weight: 1, active: true, animation_reviewed: false, ...CTA_DEFAULTS, ...EFFECT_DEFAULTS }
const WIDTHS = { desktop: 680, tablet: 520, mobile: 340 }

function FileInfo({ info }) {
  if (!info) return null
  return (
    <ul className="adm-fileinfo">
      <li><b>{info.width} × {info.height} px</b> · proporção {(info.width / info.height).toFixed(2)}</li>
      <li>{info.format || 'WEBP'}{info.size_bytes ? ` · ${kb(info.size_bytes)}` : ''}</li>
      <li>{info.animated ? <Badge tone="gold">Animada · {info.frames} quadros · {(info.duration_ms / 1000).toFixed(1)} s por ciclo</Badge> : <Badge tone="neutral">Estática</Badge>}</li>
    </ul>
  )
}

/** Arquivo de um dispositivo: envio direto (JPG, PNG, WebP, GIF, WebP animado) ou escolha na biblioteca. */
function AssetBox({ device, optional, info, canUpload, onUploaded, onLibrary, onClear, notify }) {
  const input = useRef(null)
  const [busy, setBusy] = useState(false)
  const upload = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const form = new FormData()
    form.append('file', file)
    setBusy(true)
    try {
      const asset = await request('/ad-creative-upload/', { method: 'POST', form })
      onUploaded(asset)
      notify(asset.duplicate ? 'Este arquivo já estava cadastrado: foi reaproveitado.' : 'Arquivo enviado e validado.')
      if (asset.warning) notify(asset.warning, 'info')
    } catch (error) { notify(error.message, 'error') } finally { setBusy(false) }
  }
  return (
    <div className="adm-adimg">
      <span className="adm-label">{DEVICE_LABEL[device]}{optional ? ' (opcional)' : <Req />}</span>
      {info ? <img src={info.poster || info.url} alt="" width={info.width} height={info.height} /> : <div className="adm-adimg-empty">{optional ? 'Usa a imagem do computador' : 'Sem arquivo'}</div>}
      <FileInfo info={info} />
      <div className="adm-adimg-actions">
        {canUpload && <><input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={upload} aria-label={`Enviar arquivo para ${DEVICE_LABEL[device].toLowerCase()}`} />
          <button type="button" className="adm-btn adm-btn-ghost" onClick={() => input.current?.click()} disabled={busy}><Upload size={14} aria-hidden="true" /> {busy ? 'Validando…' : 'Enviar arquivo'}</button></>}
        <button type="button" className="adm-btn adm-btn-ghost" onClick={onLibrary}><Library size={14} aria-hidden="true" /> Biblioteca</button>
        {info && optional && <button type="button" className="adm-btn adm-btn-ghost" onClick={onClear}>Remover</button>}
      </div>
    </div>
  )
}

function ColorField({ id, label, value, onChange, error }) {
  const valid = HEX.test(value)
  return (
    <Field label={label} htmlFor={id} error={error}>
      <div className="adm-colorfield"><input type="color" aria-label={`${label}: seletor de cor`} value={valid ? value : '#000000'} onChange={event => onChange(event.target.value)} />
        <input id={id} value={value} onChange={event => onChange(event.target.value.trim())} maxLength={7} placeholder="#243b6b" spellCheck={false} aria-invalid={!valid} /></div>
    </Field>
  )
}

/** Cadastro de uma peça publicitária: arquivo(s), destino, efeitos opcionais e botão adicional INDIVIDUAL, com prévia ao vivo. */
export function AdCreativeModal({ campaign, creative, canEdit, canUpload, onDone, onCancel }) {
  const toast = useToast()
  const [form, setForm] = useState(() => ({ ...EMPTY, ...(creative || {}) }))
  const [images, setImages] = useState(creative?.images || {})
  const [picker, setPicker] = useState(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [device, setDevice] = useState('desktop')
  const [replay, setReplay] = useState(0)
  const set = (name, value) => setForm(current => ({ ...current, [name]: value }))
  const notify = (message, tone) => toast(message, tone)
  const choose = (key, asset) => {
    setImages(current => ({ ...current, [key]: asset }))
    setForm(current => ({ ...current, [`image_${key}`]: asset.id, alt_text: key === 'desktop' && !current.alt_text ? asset.alt_text || '' : current.alt_text, animation_reviewed: asset.animated ? false : current.animation_reviewed }))
    setPicker(null)
  }
  const clear = key => { setImages(current => ({ ...current, [key]: null })); set(`image_${key}`, null) }
  const animated = Object.values(images).some(info => info?.animated)
  const shown = images[device] || images.desktop
  const ratio = form.cta_enabled ? contrastRatio(form.cta_bg, form.cta_color) : null
  const level = ratio === null ? null : ratio < MIN_CONTRAST ? 'blocked' : ratio < GOOD_CONTRAST ? 'warn' : 'ok'
  const preview = previewCreative(form, shown)
  const destinationOk = safeDestination(form.cta_url)
  const submit = async event => {
    event.preventDefault(); setBusy(true); setErrors({})
    const body = {
      campaign: campaign.id, name: form.name, image_desktop: form.image_desktop, image_tablet: form.image_tablet, image_mobile: form.image_mobile, target_url: form.target_url,
      alt_text: form.alt_text, title: form.title, weight: Number(form.weight), active: form.active, animation_reviewed: Boolean(form.animation_reviewed),
      effect: form.effect, effect_speed: form.effect_speed, effect_repeats: Number(form.effect_repeats),
      cta_enabled: form.cta_enabled, cta_text: form.cta_text, cta_bg: form.cta_bg, cta_color: form.cta_color, cta_shape: form.cta_shape, cta_size: form.cta_size,
      cta_position: form.cta_position, cta_align: form.cta_align, cta_url: form.cta_url, cta_effect: form.cta_effect,
    }
    try {
      const saved = creative?.id ? await request(`/ad-creatives/${creative.id}/`, { method: 'PATCH', body }) : await request('/ad-creatives/', { method: 'POST', body })
      toast('Peça salva.'); onDone(saved)
    } catch (error) { setErrors(errs(error)); if (!Object.keys(errs(error)).length) toast(error.message, 'error') } finally { setBusy(false) }
  }
  return (
    <Modal title={creative?.id ? `Peça publicitária · ${creative.name}` : 'Nova peça publicitária'} onClose={onCancel} size="lg"
      footer={<><button type="button" className="adm-btn adm-btn-ghost" onClick={onCancel}>Cancelar</button>{canEdit && <button type="submit" form="creative-form" className="adm-btn adm-btn-primary" disabled={busy}><Save size={16} aria-hidden="true" /> {busy ? 'Salvando…' : 'Salvar peça'}</button>}</>}>
      <form id="creative-form" onSubmit={submit} noValidate className="adm-creative-form">
        <RequiredNote />
        <p className="adm-muted">O anunciante fornece a peça pronta (estática ou animada): aqui você a cadastra, confere e configura. Não há editor de arte.</p>
        <fieldset className="adm-fieldset"><legend>Identificação</legend>
          <div className="adm-grid-2">
            <Field label={<>Nome da peça<Req /></>} htmlFor="cr-name" error={errors.name}><input id="cr-name" value={form.name} onChange={event => set('name', event.target.value)} maxLength={160} aria-required="true" /></Field>
            <Field label="Peso individual" htmlFor="cr-weight" error={errors.weight} hint="1 a 100: proporção entre as peças da mesma campanha."><input id="cr-weight" type="number" min={1} max={100} value={form.weight} onChange={event => set('weight', event.target.value)} /></Field>
          </div>
        </fieldset>
        <fieldset className="adm-fieldset"><legend>Arquivos da peça</legend>
          <div className="adm-adimgs">
            {['desktop', 'tablet', 'mobile'].map(key => <AssetBox key={key} device={key} optional={key !== 'desktop'} info={images[key]} canUpload={canUpload} notify={notify} onUploaded={asset => choose(key, asset)} onLibrary={() => setPicker(key)} onClear={() => clear(key)} />)}
          </div>
          {errors.image_desktop && <p className="adm-field-error">{errors.image_desktop}</p>}
          <p className="adm-muted">Formatos aceitos: JPG, PNG, WebP, GIF animado e WebP animado (até 3 MB nas animadas). O tipo real do arquivo é verificado; HTML, SVG e scripts são recusados. Sem versão específica, tablet e celular usam a imagem do computador (se a proporção servir à posição). Animações são preservadas como foram enviadas.</p>
          {animated && (
            <Notice tone="info">Peça animada: ela para sozinha após 20 s, tem botão de pausa e usa um quadro estático para quem prefere movimento reduzido. Assista à prévia e confirme a revisão abaixo para poder ativar.
              <label className="adm-check"><input type="checkbox" checked={form.animation_reviewed} onChange={event => set('animation_reviewed', event.target.checked)} /> Revisei a animação: sem flashes rápidos e adequada ao portal</label>
              {errors.animation_reviewed && <small className="adm-field-error">{errors.animation_reviewed}</small>}</Notice>
          )}
        </fieldset>
        <fieldset className="adm-fieldset"><legend>Destino e acessibilidade</legend>
          <Field label={<>Endereço de destino<Req /></>} htmlFor="cr-url" error={errors.target_url} hint="O banner inteiro é clicável. https://… ou caminho interno como /artigos/exemplo. Links externos recebem rel=&quot;sponsored&quot; e abrem em nova aba."><input id="cr-url" value={form.target_url} onChange={event => set('target_url', event.target.value)} maxLength={500} aria-required="true" /></Field>
          <div className="adm-grid-2">
            <Field label={<>Texto alternativo<Req /></>} htmlFor="cr-alt" error={errors.alt_text} hint="Descreve a peça para leitores de tela."><input id="cr-alt" value={form.alt_text} onChange={event => set('alt_text', event.target.value)} maxLength={220} aria-required="true" /></Field>
            <Field label="Título acessível" htmlFor="cr-title" error={errors.title}><input id="cr-title" value={form.title} onChange={event => set('title', event.target.value)} maxLength={160} /></Field>
          </div>
          <label className="adm-check"><input type="checkbox" checked={form.active} onChange={event => set('active', event.target.checked)} /> Peça ativa</label>
        </fieldset>
        <fieldset className="adm-fieldset"><legend>Botão adicional desta peça</legend>
          <label className="adm-check"><input type="checkbox" checked={form.cta_enabled} onChange={event => set('cta_enabled', event.target.checked)} /> Exibir um botão adicional nesta peça <small className="adm-muted">(desligado por padrão; muitas peças já trazem o botão desenhado na própria arte)</small></label>
          {!form.cta_enabled && <p className="adm-muted">Sem botão adicional: o banner inteiro continua clicável e a arte original é preservada. A configuração do botão é individual de cada peça — outras peças da campanha podem ter botões diferentes.</p>}
          {form.cta_enabled && (
            <div className="adm-ctaform">
              <Field label={<>Texto do botão<Req /></>} htmlFor="cta-text" error={errors.cta_text} hint="Até 40 caracteres, sem marcação."><input id="cta-text" value={form.cta_text} onChange={event => set('cta_text', event.target.value)} maxLength={40} placeholder="Ex.: Comprar agora" aria-required="true" /></Field>
              <ColorField id="cta-bg" label="Cor de fundo" value={form.cta_bg} onChange={value => set('cta_bg', value)} error={errors.cta_bg} />
              <ColorField id="cta-fg" label="Cor do texto" value={form.cta_color} onChange={value => set('cta_color', value)} error={errors.cta_color} />
              {ratio !== null && <p className={`adm-contrast is-${level}`} role="status">Contraste {ratio}:1 — {level === 'ok' ? 'adequado (≥ 4,5:1).' : level === 'warn' ? 'abaixo do recomendado (4,5:1): a leitura pode ficar difícil.' : 'insuficiente (mínimo 3:1): o servidor recusará esta combinação.'}</p>}
              <Field label="Formato" htmlFor="cta-shape" error={errors.cta_shape}><select id="cta-shape" value={form.cta_shape} onChange={event => set('cta_shape', event.target.value)}>{CTA_SHAPES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
              <Field label="Tamanho" htmlFor="cta-size" error={errors.cta_size}><select id="cta-size" value={form.cta_size} onChange={event => set('cta_size', event.target.value)}>{CTA_SIZES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
              <Field label="Posição" htmlFor="cta-pos" error={errors.cta_position} hint={form.cta_position.startsWith('overlay') ? 'Sobre a imagem pode encobrir texto ou logomarca da arte: confira na prévia dos três dispositivos.' : 'Abaixo da imagem não encobre a arte; a altura do botão soma-se à do anúncio.'}><select id="cta-pos" value={form.cta_position} onChange={event => set('cta_position', event.target.value)}>{CTA_POSITIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
              <Field label="Alinhamento" htmlFor="cta-align" error={errors.cta_align}><select id="cta-align" value={form.cta_align} onChange={event => set('cta_align', event.target.value)}>{CTA_ALIGNS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
              <Field label="Efeito do botão" htmlFor="cta-fx" error={errors.cta_effect} hint="Discreto, finito e desligado com “reduzir movimento”."><select id="cta-fx" value={form.cta_effect} onChange={event => set('cta_effect', event.target.value)}>{CTA_EFFECTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
              <Field label="Destino do botão (opcional)" htmlFor="cta-url" error={errors.cta_url || (!destinationOk ? 'Use http, https ou um caminho interno.' : undefined)} hint="Vazio: usa o destino da peça. Nunca aceita javascript:, data: ou outros esquemas." className="adm-span-2"><input id="cta-url" value={form.cta_url} onChange={event => set('cta_url', event.target.value)} maxLength={500} placeholder="https://…" /></Field>
            </div>
          )}
        </fieldset>
        <fieldset className="adm-fieldset"><legend>Efeito adicional da peça (opcional)</legend>
          <div className="adm-grid-3">
            <Field label="Efeito" htmlFor="fx-name" error={errors.effect} hint="Além da animação do próprio arquivo. Desligado por padrão."><select id="fx-name" value={form.effect} onChange={event => set('effect', event.target.value)}>{EFFECTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
            <Field label="Velocidade" htmlFor="fx-speed" error={errors.effect_speed} hint="Nunca rápida: evita piscadas."><select id="fx-speed" value={form.effect_speed} disabled={form.effect === 'none'} onChange={event => set('effect_speed', event.target.value)}>{EFFECT_SPEEDS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
            <Field label="Repetições (1 a 3)" htmlFor="fx-n" error={errors.effect_repeats} hint="Não repete indefinidamente."><input id="fx-n" type="number" min={1} max={3} value={form.effect_repeats} disabled={form.effect === 'none'} onChange={event => set('effect_repeats', event.target.value)} /></Field>
          </div>
          <Help title="Sobre os efeitos"><p>Os efeitos são sutis (variações de até 3%), começam 1 s após o anúncio aparecer e param sozinhos. Não alteram o tamanho reservado, não geram novas impressões e ficam desativados para quem escolheu “reduzir movimento” no sistema. O botão de pausa das peças animadas continua disponível.</p></Help>
        </fieldset>
        <section className="adm-prevpanel" aria-label="Prévia da peça">
          <div className="adm-tabs" role="tablist" aria-label="Dispositivo da prévia">{Object.entries(DEVICE_LABEL).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={device === key} className={device === key ? 'is-active' : ''} onClick={() => setDevice(key)}>{label}</button>)}</div>
          <div className="adm-prevframe" style={{ width: WIDTHS[device], maxWidth: '100%' }} onClickCapture={event => { if (event.target.closest('a')) event.preventDefault() }}>
            {preview ? <CreativeAd key={`${device}-${replay}-${form.effect}-${form.cta_position}-${form.effect_speed}-${form.effect_repeats}`} ad={{ key: 'preview', creatives: [preview], creative: preview }} variant="horizontal" className="" style={{}} format="responsive" limit={1} /> : <div className="adm-adimg-empty">Envie ou escolha o arquivo do computador para ver a prévia</div>}
          </div>
          <div className="adm-form-actions"><button type="button" className="adm-btn adm-btn-ghost" onClick={() => setReplay(value => value + 1)} disabled={!preview}><Film size={14} aria-hidden="true" /> Reproduzir efeitos</button></div>
          <p className="adm-muted">Prévia fiel ao site: mesma imagem e mesmos estilos; os links ficam desativados e nada é contabilizado. Largura simulada de {DEVICE_LABEL[device].toLowerCase()}: {WIDTHS[device]} px.{creative?.compatible?.[device] && ` Proporção ${creative.compatible[device].ratio ?? '—'}; formatos de posição compatíveis: ${creative.compatible[device].formats.length ? creative.compatible[device].formats.map(f => f.replace('x', ' × ')).join(', ') : 'nenhum (a peça não será exibida em posições fixas)'}.`}</p>
          {(creative?.warnings || []).map(note => <Notice key={note}>{note}</Notice>)}
        </section>
      </form>
      {picker && <MediaPicker onClose={() => setPicker(null)} onSelect={asset => choose(picker, { ...asset, format: 'WEBP' })} extraParams={{ ads: 1 }} />}
    </Modal>
  )
}

