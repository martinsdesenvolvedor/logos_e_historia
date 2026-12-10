// Passagem da autorização administrativa entre abas do mesmo navegador.
//
// A chave fica em sessionStorage (por aba, nunca em cookie nem URL). Uma aba nova aberta por link com rel="noopener"
// (todos os "Ver no site" e "Cadastrar" do painel) nasce SEM a chave e pedia a senha de novo, mesmo com a autorização
// ainda válida no servidor. Aqui a aba nova pergunta, pelo canal do próprio navegador (mesma origem), às abas abertas
// do painel; uma que tenha a chave a entrega. Não persiste nada além do que o sessionStorage já guarda, não amplia a
// validade (o servidor continua exigindo inatividade <= 30 min e duração <= 8 h) e não funciona com todas as abas fechadas.
const CHANNEL = 'logos-admin-handoff'

export function createHandoff({ store, makeChannel = () => new BroadcastChannel(CHANNEL), wait = 400, newId = () => Math.random().toString(36).slice(2) }) {
  let channel = null
  try { channel = makeChannel() } catch { /* navegador sem BroadcastChannel: cada aba pede a senha, como antes */ }
  if (channel) {
    channel.onmessage = event => {
      const data = event.data || {}
      const key = store.get()
      if (data.type === 'ask' && key) channel.postMessage({ type: 'offer', to: data.id, key })
    }
  }
  /** Devolve a chave recebida de outra aba (e a guarda nesta), ou null se ninguém respondeu a tempo. */
  const request = () => new Promise(resolve => {
    if (!channel) { resolve(null); return }
    const id = newId()
    const listener = event => {
      const data = event.data || {}
      if (data.type !== 'offer' || data.to !== id || typeof data.key !== 'string' || data.key.length > 200) return
      done(data.key)
    }
    const timer = setTimeout(() => done(null), wait)
    function done(key) {
      clearTimeout(timer)
      channel.removeEventListener('message', listener)
      if (key) store.set(key)
      resolve(key)
    }
    channel.addEventListener('message', listener)
    channel.postMessage({ type: 'ask', id })
  })
  return { request, close: () => channel?.close() }
}
