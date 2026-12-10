import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { AppShell } from './components/SiteLayout'

const AdminApp = lazy(() => import('./admin/AdminApp'))
const HomePage = lazy(() => import('./pages/HomePage'))
const ArticlePage = lazy(() => import('./pages/ArticlePage'))
const LibraryPage = lazy(() => import('./pages/LibraryPage').then(module => ({ default: module.LibraryPage })))
const CategoriesPage = lazy(() => import('./pages/LibraryPage').then(module => ({ default: module.CategoriesPage })))
const ThemesPage = lazy(() => import('./pages/LibraryPage').then(module => ({ default: module.ThemesPage })))
const TextPage = lazy(() => import('./pages/InstitutionalPages').then(module => ({ default: module.TextPage })))
const ContactPage = lazy(() => import('./pages/InstitutionalPages').then(module => ({ default: module.ContactPage })))
const RegisterPage = lazy(() => import('./pages/AuthPages').then(module => ({ default: module.RegisterPage })))
const LoginPage = lazy(() => import('./pages/AuthPages').then(module => ({ default: module.LoginPage })))
const ActivatePage = lazy(() => import('./pages/AuthPages').then(module => ({ default: module.ActivatePage })))
const SavedArticlesPage = lazy(() => import('./pages/SavedArticlesPage'))
const BibliographyPage = lazy(() => import('./pages/BibliographyPage'))
const PeoplePage = lazy(() => import('./pages/PeoplePage').then(module => ({ default: module.PeoplePage })))
const PersonPage = lazy(() => import('./pages/PeoplePage').then(module => ({ default: module.PersonPage })))
const EventsPage = lazy(() => import('./pages/EventsPage').then(module => ({ default: module.EventsPage })))
const EventPage = lazy(() => import('./pages/EventsPage').then(module => ({ default: module.EventPage })))
const GlossaryPage = lazy(() => import('./pages/GlossaryPage').then(module => ({ default: module.GlossaryPage })))
const GlossaryTermPage = lazy(() => import('./pages/GlossaryPage').then(module => ({ default: module.GlossaryTermPage })))
const DocumentsPage = lazy(() => import('./pages/DocumentsPage').then(module => ({ default: module.DocumentsPage })))
const DocumentPage = lazy(() => import('./pages/DocumentsPage').then(module => ({ default: module.DocumentPage })))
const SearchPage = lazy(() => import('./pages/SearchPage'))
const TimelinePage = lazy(() => import('./pages/TimelinePage').then(module => ({ default: module.TimelinePage })))
const NotFoundPage = lazy(() => import('./pages/AuthPages').then(module => ({ default: module.NotFoundPage })))

function PageFallback() {
  return <main id="conteudo" className="page shell" aria-busy="true"><div className="page-skeleton"><span /><span /><span /></div></main>
}

export default function App() {
  return (
    <Routes>
      <Route path="/painel-admin/*" element={<Suspense fallback={<PageFallback />}><AdminApp /></Suspense>} />
      <Route path="*" element={<PublicSite />} />
    </Routes>
  )
}

function PublicSite() {
  return (
    <AppShell>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/artigos" element={<LibraryPage />} />
          <Route path="/artigos/:slug" element={<ArticlePage />} />
          <Route path="/categorias" element={<CategoriesPage />} />
          <Route path="/temas" element={<ThemesPage />} />
          <Route path="/bibliografia" element={<BibliographyPage />} />
          <Route path="/personagens" element={<PeoplePage />} />
          <Route path="/personagens/:slug" element={<PersonPage />} />
          <Route path="/eventos" element={<EventsPage />} />
          <Route path="/eventos/:slug" element={<EventPage />} />
          <Route path="/linha-do-tempo" element={<TimelinePage />} />
          <Route path="/glossario" element={<GlossaryPage />} />
          <Route path="/glossario/:slug" element={<GlossaryTermPage />} />
          <Route path="/pesquisa" element={<SearchPage />} />
          <Route path="/documentos" element={<DocumentsPage />} />
          <Route path="/documentos/:slug" element={<DocumentPage />} />
          <Route path="/sobre" element={<TextPage kind="sobre" />} />
          <Route path="/autor" element={<TextPage kind="autor" />} />
          <Route path="/privacidade" element={<TextPage kind="privacidade" />} />
          <Route path="/termos" element={<TextPage kind="termos" />} />
          <Route path="/politica-editorial" element={<TextPage kind="politica" />} />
          <Route path="/contato" element={<ContactPage />} />
          <Route path="/cadastro" element={<RegisterPage />} />
          <Route path="/entrar" element={<LoginPage />} />
          <Route path="/ativar/:uid/:token" element={<ActivatePage />} />
          <Route path="/ativar" element={<ActivatePage />} />
          <Route path="/minha-conta/artigos-salvos" element={<SavedArticlesPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </AppShell>
  )
}
