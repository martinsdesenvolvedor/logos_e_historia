import { useEffect, useState } from 'react'
import { PageIntro } from '../components/PageIntro'
import { ArrowRight, CheckCircle2, LockKeyhole, Mail, UserRound } from 'lucide-react'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import { returnStore, safeReturn } from '../lib/returnTo'
import { post } from '../api'
import { useAuth } from '../context/AuthContext'
import { useDocumentMeta } from '../hooks/useDocumentMeta'

function AuthShell({ eyebrow, title, description, crumb, children }) {
  return <main id="conteudo" tabIndex="-1" className="page shell auth-page"><PageIntro eyebrow={eyebrow} title={title} lead={description} crumbs={[{ label: crumb, current: true }]} /><section className="auth-aside"><div><LockKeyhole /><span><b>Conta protegida</b><small>Seu e-mail precisa ser confirmado antes do primeiro acesso.</small></span></div></section>{children}</main>
}
export function RegisterPage() {
  const [status, setStatus] = useState({ type: '', message: '', activationUrl: '' }); const [submittedEmail, setSubmittedEmail] = useState(''); const { user } = useAuth(); const location = useLocation(); const from = safeReturn(location.state?.from)
  useDocumentMeta({ title: 'Criar conta', description: 'Cadastre-se no Logos & História para participar dos comentários.' })
  if (user) return <Navigate to={from || '/'} replace />
  const submit = async event => { event.preventDefault(); returnStore.set(from); const form = event.currentTarget; const values = Object.fromEntries(new FormData(form)); setSubmittedEmail(values.email); setStatus({ type: 'loading', message: '', activationUrl: '' }); try { const data = await post('/auth/register/', values); form.reset(); setStatus({ type: 'success', message: data.detail, activationUrl: data.activation_url || '' }) } catch (error) { setStatus({ type: 'error', message: error.userMessage || error.message, activationUrl: '' }) } }
  const resend = async () => { if (!submittedEmail) return; setStatus({ type: 'loading', message: '', activationUrl: '' }); try { const data = await post('/auth/resend-activation/', { email: submittedEmail }); setStatus({ type: 'success', message: data.detail, activationUrl: data.activation_url || '' }) } catch (error) { setStatus({ type: 'error', message: error.userMessage || error.message, activationUrl: '' }) } }
  return <AuthShell crumb="Cadastro" eyebrow="PARTICIPE" title="Crie sua conta" description="Uma conta gratuita permite comentar nos artigos e participar das conversas da comunidade."><form className="auth-form" onSubmit={submit}><label><span><UserRound />Nome</span><input name="name" autoComplete="name" required /></label><label><span><Mail />E-mail</span><input name="email" type="email" autoComplete="email" required /></label><label><span><LockKeyhole />Senha</span><input name="password" type="password" minLength="8" autoComplete="new-password" required /><small>Use pelo menos 8 caracteres e evite senhas comuns.</small></label><button className="button button-arrow" disabled={status.type === 'loading'}>{status.type === 'loading' ? 'Aguarde…' : <>Criar conta <ArrowRight /></>}</button>{status.message && <output className={status.type}>{status.type === 'success' && <CheckCircle2 />}{status.message}</output>}{status.activationUrl && <a className="activation-direct-link" href={status.activationUrl}>Confirmar meu e-mail agora <ArrowRight /></a>}{status.type === 'error' && submittedEmail && <button className="resend-link" type="button" onClick={resend}>Gerar novo link de confirmação</button>}<p>Já possui conta? <Link to="/entrar">Entrar</Link></p></form></AuthShell>
}
export function LoginPage() {
  const [error, setError] = useState(''); const { user, login, sessionEnded } = useAuth(); const location = useLocation()
  const from = safeReturn(location.state?.from)
  useDocumentMeta({ title: 'Entrar', description: 'Entre em sua conta do Logos & História.' })
  if (user) return <Navigate to={from || '/'} replace /> // único redirecionamento após o login (sem navigate(-1) concorrente)
  const submit = async event => { event.preventDefault(); setError(''); try { await login(Object.fromEntries(new FormData(event.currentTarget))) } catch (requestError) { setError(requestError.message) } }
  return <AuthShell crumb="Entrar" eyebrow="BEM-VINDO" title="Entre em sua conta" description="Continue a leitura e participe dos comentários com seu nome público."><form className="auth-form" onSubmit={submit}><label><span><Mail />E-mail</span><input name="email" type="email" autoComplete="email" required /></label><label><span><LockKeyhole />Senha</span><input name="password" type="password" autoComplete="current-password" required /></label><button className="button button-arrow">Entrar <ArrowRight /></button>{error && <output className="error">{error}</output>}{sessionEnded && !error && <output role="status">Sua sessão terminou. Entre novamente para continuar.</output>}<p>Ainda não possui conta? <Link to="/cadastro" state={{ from }}>Cadastre-se</Link></p></form></AuthShell>
}
export function ActivatePage() {
  const { uid, token } = useParams(); const { activate } = useAuth(); const [status, setStatus] = useState(uid && token ? 'loading' : 'missing'); const [back] = useState(() => returnStore.take())
  useDocumentMeta({ title: 'Ativar conta', description: 'Confirmação de cadastro no Logos & História.' })
  useEffect(() => { if (!uid || !token) return; activate(uid, token).then(() => setStatus('success')).catch(() => setStatus('error')) }, [activate, token, uid])
  return <main id="conteudo" tabIndex="-1" className="page shell activation-page"><div>{status === 'missing' && <><Mail /><h1>Use o link completo</h1><p>Para confirmar sua conta, abra o endereço completo enviado no e-mail. Em desenvolvimento, copie no terminal do Django a URL que começa com <b>http://localhost:5173/ativar/</b> e contém o identificador e o token depois de “ativar”.</p><Link className="resend-guide" to="/cadastro">Voltar ao cadastro</Link></>}{status === 'loading' && <><span className="activation-spinner" /><h1>Confirmando seu e-mail…</h1></>}{status === 'success' && <><CheckCircle2 /><h1>Conta ativada</h1><p>Seu e-mail foi confirmado e você já está conectado.</p>{back ? <Link className="button" to={back}>Voltar à leitura</Link> : <Link className="button" to="/artigos">Explorar artigos</Link>}</>}{status === 'error' && <><LockKeyhole /><h1>Link inválido ou expirado</h1><p>O endereço de ativação não pôde ser validado. Solicite um novo link na página de cadastro.</p><Link to="/cadastro">Voltar ao cadastro</Link></>}</div></main>
}

export function NotFoundPage() {
  useDocumentMeta({ title: 'Página não encontrada', description: 'O endereço informado não existe no Logos & História.' })
  return <main id="conteudo" tabIndex="-1" className="page shell activation-page"><div><span className="not-found-code">404</span><h1>Página não encontrada</h1><p>O endereço pode estar incompleto ou ter sido alterado.</p><Link className="button" to="/">Voltar ao início</Link></div></main>
}
