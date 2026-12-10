import React from 'react'; import ReactDOM from 'react-dom/client'; import {BrowserRouter} from 'react-router-dom'; import App from './App'; import {AuthProvider} from './context/AuthContext'; import './styles.css';
// Aba antiga após uma nova publicação: o arquivo versionado de uma tela nova não existe mais.
// - Com alterações não salvas (editor do painel): NUNCA recarrega; avisa e deixa o administrador salvar antes.
// - Sem alterações pendentes: recarrega uma única vez por minuto. Nunca é periódico: só reage a falha de carregamento de arquivo.
window.addEventListener('vite:preloadError', event => {
  event.preventDefault()
  if (window.__logosUnsaved) { window.dispatchEvent(new CustomEvent('logos:update-available')); return }
  const last = Number(sessionStorage.getItem('logos-chunk-reload') || 0)
  if (Date.now() - last > 60000) { sessionStorage.setItem('logos-chunk-reload', String(Date.now())); window.location.reload() }
})
ReactDOM.createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><AuthProvider><App/></AuthProvider></BrowserRouter></React.StrictMode>)
