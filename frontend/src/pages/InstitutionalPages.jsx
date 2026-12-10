import { useRef, useState } from 'react'
import { ArrowRight, CheckCircle2, Send } from 'lucide-react'
import { Link } from 'react-router-dom'
import { post } from '../api'
import { institutionalPages } from '../data/content'
import { useDocumentMeta } from '../hooks/useDocumentMeta'
import { PageIntro } from '../components/PageIntro'
import { openCookiePreferences } from '../lib/consent'
import { loadRecaptcha, recaptchaEnabled, recaptchaToken } from '../lib/recaptcha'

export function TextPage({ kind }) {
  const page = institutionalPages[kind]
  const youtubeUrl = 'https://www.youtube.com/@logosehistoria'
  const renderParagraph = (paragraph, index) => kind === 'sobre' && index === 1
    ? <p key={index}>{paragraph} Conheça o canal em <a href={youtubeUrl} target="_blank" rel="noopener noreferrer" aria-label="Abrir o canal Logos & História no YouTube em uma nova aba">youtube.com/@logosehistoria</a>.</p>
    : <p key={index}>{paragraph}</p>
  useDocumentMeta({ title: page.title, description: page.description, schema: kind === 'autor' ? { '@context': 'https://schema.org', '@type': 'Person', name: 'W. Martins', jobTitle: 'Teólogo e pesquisador', url: `${window.location.origin}/autor`, worksFor: { '@type': 'Organization', name: 'Logos & História' } } : undefined })
  return <main id="conteudo" tabIndex="-1" className={`page shell textpage textpage-${kind}`}><PageIntro eyebrow="LOGOS & HISTÓRIA" title={page.title} lead={page.description} crumbs={[{ label: { sobre: 'Sobre o projeto', politica: 'Política editorial', autor: 'Sobre o autor' }[kind] || page.title, current: true }]} /><div className="institutional-layout"><aside><span>LH</span><small>{kind === 'autor' ? 'AUTORIA E MÉTODO' : 'IDENTIDADE EDITORIAL'}</small></aside><div className="institutional-copy">{page.draft && <p className="draft-note" role="note">Texto provisório, em revisão pelo responsável editorial.</p>}{page.paragraphs.map(renderParagraph)}{kind === 'privacidade' && <p>Documentos do Google: <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Política de Privacidade</a> e <a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer">Termos de Serviço</a>.</p>}{kind === 'privacidade' && <p><button type="button" className="button" onClick={openCookiePreferences}>Preferências de cookies</button></p>}</div></div>{kind === 'sobre' && <div className="institutional-cta"><span>Continue explorando</span><h2>Conhecimento organizado para leitura e estudo.</h2><Link className="button button-arrow" to="/categorias">Conheça as séries <ArrowRight /></Link></div>}</main>
}

export function ContactPage() {
  const [status, setStatus] = useState({ type: '', message: '' })
  useDocumentMeta({ title: 'Contato editorial', description: 'Envie dúvidas, correções, sugestões de pauta ou convites ao Logos & História.' })
  const sending = useRef(false) // impede dois envios simultâneos (duplo clique, Enter repetido)
  const submit = async event => {
    event.preventDefault()
    if (sending.current) return
    sending.current = true
    setStatus({ type: 'loading', message: 'Enviando mensagem…' })
    const form = event.currentTarget // o navegador já validou os campos obrigatórios antes de chegar aqui
    const fields = Object.fromEntries(new FormData(form))
    try {
      let token
      try { token = await recaptchaToken('contact_submit') } catch { setStatus({ type: 'error', message: 'Não foi possível carregar a verificação de segurança. Sua mensagem não foi enviada; confira a conexão e tente novamente.' }); return }
      await post('/contact/', token ? { ...fields, recaptcha_token: token } : fields)
      form.reset(); setStatus({ type: 'success', message: 'Mensagem enviada. Obrigado pelo contato.' })
    } catch (error) {
      // os campos permanecem preenchidos para uma nova tentativa
      const message = error.status === 429 ? 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.'
        : (error.status === 400 || error.status === 503) && error.data?.detail ? error.data.detail
          : 'Não foi possível enviar. Revise os campos e tente novamente.'
      setStatus({ type: 'error', message })
    } finally { sending.current = false }
  }
  return <main id="conteudo" tabIndex="-1" className="page shell contact-page"><PageIntro eyebrow="FALE CONOSCO" title="Contato editorial" lead="Correções, sugestões de pauta, convites e conversas que merecem continuidade." crumbs={[{ label: 'Contato', current: true }]} /><aside className="contact-intro"><div className="contact-brand"><img src="/logo.png" width="184" height="184" alt="Logos & História" /><b>LÓGOS <i>&</i> HISTÓRIA</b><small>FÉ · CONHECIMENTO · VERDADE</small><i className="contact-rule" aria-hidden="true" /><p>Um espaço de diálogo, conhecimento e compromisso com a verdade histórica e bíblica.</p></div><div className="contact-privacy"><small>COMPROMISSO</small><b>Respondemos com atenção e preservamos seus dados.</b><p>Usamos suas informações somente para responder a esta mensagem, conforme a <Link to="/privacidade">Política de Privacidade</Link>.</p></div></aside><form className="contact-form" onSubmit={submit} onFocus={() => { loadRecaptcha().catch(() => {}) }}><div className="field-row"><label>Nome<input name="name" autoComplete="name" required /></label><label>E-mail<input name="email" type="email" autoComplete="email" required /></label></div><label>Assunto<input name="subject" required /></label><label>Mensagem<textarea name="message" rows="7" required /></label><label className="check"><input name="privacy_consent" value="true" type="checkbox" required /><span>Li e aceito a <Link to="/privacidade">Política de Privacidade</Link>.</span></label><button className="button button-arrow" disabled={status.type === 'loading'}>{status.type === 'loading' ? 'Enviando…' : <>Enviar mensagem <Send size={17} /></>}</button>{status.message && <output className={status.type}>{status.type === 'success' && <CheckCircle2 size={18} />}{status.message}</output>}{recaptchaEnabled && <p className="recaptcha-note">Este formulário é protegido pelo reCAPTCHA; aplicam-se a <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Política de Privacidade</a> e os <a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer">Termos de Serviço</a> do Google.</p>}</form></main>
}
