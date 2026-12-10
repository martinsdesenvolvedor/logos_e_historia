/* reCAPTCHA v3: o script do Google só é carregado quando o visitante começa a usar um formulário protegido.
 * Só a chave pública existe aqui; quem decide se o envio vale é sempre o backend. Nenhum campo do formulário vai ao Google. */
const SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY || ''
export const recaptchaEnabled = import.meta.env.VITE_RECAPTCHA_ENABLED === 'true' && Boolean(SITE_KEY)
const WAIT = 10000

let loading = null

const withTimeout = promise => new Promise((resolve, reject) => {
  const timer = window.setTimeout(() => reject(new Error('recaptcha-timeout')), WAIT)
  Promise.resolve(promise).then(
    value => { window.clearTimeout(timer); resolve(value) },
    error => { window.clearTimeout(timer); reject(error) },
  )
})

/** Carrega o script uma única vez; se falhar, a próxima tentativa recomeça. */
export function loadRecaptcha() {
  if (!recaptchaEnabled) return Promise.resolve()
  if (!loading) {
    let script = null
    loading = withTimeout(new Promise((resolve, reject) => {
      const ready = () => window.grecaptcha.ready(resolve)
      if (window.grecaptcha?.ready) { ready(); return }
      script = document.createElement('script')
      script.async = true
      script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(SITE_KEY)}`
      script.onload = ready
      script.onerror = () => reject(new Error('recaptcha-load'))
      document.head.appendChild(script)
    })).catch(error => { script?.remove(); loading = null; throw error })
  }
  return loading
}

/** Token novo para cada envio (vale 2 minutos e uma única vez). Vazio quando a proteção está desligada. */
export async function recaptchaToken(action) {
  if (!recaptchaEnabled) return ''
  await loadRecaptcha()
  return withTimeout(window.grecaptcha.execute(SITE_KEY, { action }))
}
