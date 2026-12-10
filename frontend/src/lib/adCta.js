/**
 * Botão adicional (CTA) e efeitos por peça: opções e contraste (funções puras, testadas com `node --test`).
 * Espelha articles/ad_rules.py; o servidor continua sendo a autoridade (valida e recusa o que não passa).
 */
export const CTA_SHAPES = [['rect', 'Retangular'], ['rounded', 'Arredondado'], ['pill', 'Oval']]
export const CTA_SIZES = [['sm', 'Pequeno'], ['md', 'Médio'], ['lg', 'Grande']]
export const CTA_POSITIONS = [['below', 'Abaixo da imagem (recomendado)'], ['overlay-bottom', 'Sobre a imagem · rodapé'], ['overlay-top', 'Sobre a imagem · topo']]
export const CTA_ALIGNS = [['left', 'Esquerda'], ['center', 'Centro'], ['right', 'Direita']]
export const CTA_EFFECTS = [['none', 'Sem efeito'], ['pulse', 'Pulsação suave']]
export const EFFECTS = [['none', 'Sem efeito'], ['pulse', 'Pulsação suave'], ['shine', 'Brilho deslizante'], ['fade', 'Transição suave de luminosidade'], ['zoom', 'Ampliação discreta']]
export const EFFECT_SPEEDS = [['slow', 'Lenta'], ['normal', 'Normal']]
export const MIN_CONTRAST = 3
export const GOOD_CONTRAST = 4.5
export const HEX = /^#[0-9a-fA-F]{6}$/

export const CTA_DEFAULTS = { cta_enabled: false, cta_text: '', cta_bg: '#243b6b', cta_color: '#ffffff', cta_shape: 'rounded', cta_size: 'md', cta_position: 'below', cta_align: 'center', cta_url: '', cta_effect: 'none' }
export const EFFECT_DEFAULTS = { effect: 'none', effect_speed: 'slow', effect_repeats: 2 }

/** Razão de contraste WCAG entre duas cores #RRGGBB (null se alguma for inválida). */
export function contrastRatio(a, b) {
  if (!HEX.test(a) || !HEX.test(b)) return null
  const lum = color => {
    const [r, g, bl] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100
}

/** 'blocked' (< 3:1: o servidor recusa), 'warn' (< 4.5:1), 'ok' ou null (cores incompletas). */
export function contrastLevel(bg, fg) {
  const ratio = contrastRatio(bg, fg)
  if (ratio === null) return null
  return ratio < MIN_CONTRAST ? 'blocked' : ratio < GOOD_CONTRAST ? 'warn' : 'ok'
}

/** Destino do botão: só http(s) e caminhos internos (espelha ad_rules.clean_target_url, sem substituir a validação do servidor). */
export function safeDestination(url) {
  const value = String(url || '').trim()
  if (!value) return true
  if (/[\s\\]/.test(value)) return false
  if (value.startsWith('/')) return !value.startsWith('//') && !/^\/(api|painel-admin)/i.test(value)
  try { const parsed = new URL(value); return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password } catch { return false }
}

/** Peça simulada para a prévia do painel: a mesma imagem nos três dispositivos (o quadro mostra a largura escolhida). */
export function previewCreative(form, image) {
  if (!image) return null
  const source = { url: image.url, srcset: image.srcset || '', width: image.width, height: image.height, animated: Boolean(image.animated), poster: image.poster || '' }
  const external = !String(form.target_url || '').startsWith('/')
  const destination = form.cta_url || form.target_url || '#'
  return {
    token: null, alt: form.alt_text || 'Prévia da peça', title: form.title || '', preview: true, href: '#', external,
    sources: { desktop: source, tablet: source, mobile: source },
    effect: form.effect && form.effect !== 'none' ? { name: form.effect, speed: form.effect_speed, repeats: Number(form.effect_repeats) || 2 } : null,
    cta: form.cta_enabled && form.cta_text ? { text: form.cta_text, bg: form.cta_bg, color: form.cta_color, shape: form.cta_shape, size: form.cta_size, position: form.cta_position, align: form.cta_align, effect: form.cta_effect, href: '#', external: !destination.startsWith('/') } : null,
  }
}
