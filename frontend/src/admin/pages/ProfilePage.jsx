import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { api } from '../adminApi'
import { useAdmin } from '../AdminSession'
import { Badge, Card, Failure, Field, Loading, Notice, PageHeader, fmtDateTime, useToast } from '../ui'

export default function ProfilePage() {
  const { caps, setCaps } = useAdmin()
  const toast = useToast()
  const [profile, setProfile] = useState(null)
  const [error, setError] = useState(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [nonce, setNonce] = useState(0)
  useEffect(() => { api.get('/profile/').then(data => { setProfile(data); setName(data.name || '') }).catch(setError) }, [nonce])

  const save = async event => {
    event.preventDefault()
    setBusy(true)
    try { const data = await api.patch('/profile/', { name }); setCaps({ ...caps, ...data }); setProfile(current => ({ ...current, ...data })); toast('Nome público atualizado.') } catch (e) { toast(e.message, 'error') } finally { setBusy(false) }
  }
  const revokeOthers = async () => {
    try { const data = await api.post('/profile/'); toast(data.revoked ? `${data.revoked} outra(s) autorização(ões) encerrada(s).` : 'Não há outras autorizações ativas.') } catch (e) { toast(e.message, 'error') }
  }
  if (error) return <Failure error={error} onRetry={() => { setError(null); setNonce(v => v + 1) }} />
  if (!profile) return <Loading />
  const roleBadges = profile.is_superuser ? [<Badge key="su" tone="gold">Superusuário</Badge>] : profile.groups.length ? profile.groups.map(g => <Badge key={g} tone="gold">{g}</Badge>) : [<Badge key="staff">Equipe</Badge>]
  return (
    <>
      <PageHeader title="Meu perfil" subtitle="Dados da sua conta administrativa." />
      <div className="adm-grid-2">
        <Card title="Identificação">
          <form onSubmit={save} className="adm-form">
            <Field label="Nome público" htmlFor="pf-name" hint="Aparece nos comentários e na saudação do site."><input id="pf-name" value={name} onChange={e => setName(e.target.value)} maxLength={150} required /></Field>
            <Field label="E-mail da conta" htmlFor="pf-email" hint="Visível apenas para você. Não é exibido no cabeçalho do site."><input id="pf-email" value={profile.email || ''} readOnly /></Field>
            <button className="adm-btn adm-btn-primary" disabled={busy || !name.trim()}>{busy ? 'Salvando…' : 'Salvar nome'}</button>
          </form>
        </Card>
        <Card title="Acesso e segurança">
          <p className="adm-muted">Perfil</p><div className="adm-badges">{roleBadges}</div>
          {caps?.session && <Notice><ShieldCheck size={0} aria-hidden="true" />A autorização administrativa expira por inatividade em {Math.round(caps.session.idle_seconds / 60)} min e, no máximo, em {Math.round(caps.session.max_seconds / 3600)} h. Válida até {fmtDateTime(caps.session.expires_at)}.</Notice>}
          <div className="adm-stack">
            <button className="adm-btn adm-btn-ghost" onClick={revokeOthers}><ShieldCheck size={15} aria-hidden="true" /> Encerrar outras autorizações</button>
            <Link className="adm-link" to="/painel-admin/historico">Ver histórico administrativo →</Link>
          </div>
        </Card>
      </div>
    </>
  )
}
