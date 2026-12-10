import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { CONSENT_CHANGED, OPEN_PREFERENCES, getConsent, openCookiePreferences, saveConsent } from '../lib/consent'

/** Aviso de cookies (não bloqueia a navegação) e janela de preferências, reaberta pelo rodapé. */
export function CookieConsent() {
  const [decided, setDecided] = useState(() => Boolean(getConsent()))
  const [open, setOpen] = useState(false)
  const [analytics, setAnalytics] = useState(false)
  const dialog = useRef(null)

  useEffect(() => {
    const show = () => { setAnalytics(Boolean(getConsent()?.analytics)); setOpen(true) }
    const changed = () => setDecided(Boolean(getConsent()))
    window.addEventListener(OPEN_PREFERENCES, show)
    window.addEventListener(CONSENT_CHANGED, changed)
    return () => { window.removeEventListener(OPEN_PREFERENCES, show); window.removeEventListener(CONSENT_CHANGED, changed) }
  }, [])

  // <dialog> nativo: prende o foco, fecha com Esc e devolve o foco a quem abriu
  useEffect(() => {
    const node = dialog.current
    if (open && node && !node.open) node.showModal()
    if (!open && node?.open) node.close()
  }, [open])

  const choose = value => { setOpen(false); setDecided(true); saveConsent(value) }

  return (
    <>
      {!decided && (
        <section className="cookie" role="region" aria-labelledby="cookie-title">
          <div className="cookie-text">
            <b id="cookie-title">Sua privacidade importa</b>
            <p>Usamos cookies essenciais para o site funcionar. Só com a sua permissão usamos o Google Analytics para estatísticas de leitura. <Link to="/privacidade">Política de privacidade</Link></p>
          </div>
          <div className="cookie-actions">
            <button type="button" className="cookie-choice" onClick={() => choose(false)}>Rejeitar cookies opcionais</button>
            <button type="button" className="cookie-choice" onClick={() => choose(true)}>Aceitar todos</button>
            <button type="button" className="cookie-custom" onClick={openCookiePreferences}>Personalizar preferências</button>
          </div>
        </section>
      )}
      <dialog ref={dialog} className="cookie-dialog" aria-labelledby="cookie-dialog-title" onClose={() => setOpen(false)}>
        <div className="cookie-dialog-head">
          <h2 id="cookie-dialog-title">Preferências de cookies</h2>
          <button type="button" className="cookie-close" onClick={() => setOpen(false)} aria-label="Fechar sem alterar"><X size={20} aria-hidden="true" /></button>
        </div>
        <label className="cookie-category">
          <input type="checkbox" checked disabled />
          <span><b>Cookies essenciais</b><small>Sempre ativos: login, segurança dos formulários e suas preferências de leitura.</small></span>
        </label>
        <label className="cookie-category">
          <input type="checkbox" checked={analytics} onChange={event => setAnalytics(event.target.checked)} />
          <span><b>Cookies de análise e estatísticas</b><small>Google Analytics: páginas e artigos mais lidos, em estatísticas agregadas.</small></span>
        </label>
        <label className="cookie-category">
          <input type="checkbox" checked={false} disabled readOnly />
          <span><b>Cookies de publicidade</b><small>Não utilizamos no momento.</small></span>
        </label>
        <div className="cookie-actions">
          <button type="button" className="cookie-choice" onClick={() => choose(false)}>Rejeitar cookies opcionais</button>
          <button type="button" className="cookie-choice" onClick={() => choose(true)}>Aceitar todos</button>
          <button type="button" className="cookie-save" onClick={() => choose(analytics)}>Salvar preferências</button>
        </div>
      </dialog>
    </>
  )
}
