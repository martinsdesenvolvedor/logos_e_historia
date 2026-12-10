/**
 * PRÉ-VISUALIZAÇÃO DO MODELO DA HOME — DEMONSTRAÇÃO (somente ensaio, somente administradores).
 *
 * Reproduz o PDF "Home Refinamento Visual 9 páginas (revisado)" com as imagens do esboço (pasta demo/img, WebP no tamanho
 * nativo, sem ampliação). Nada aqui é persistido: os artigos reais citados no PDF (nº 01–03) mantêm slug, número, tempo
 * de leitura e visualizações vindos da API; os demais itens são ilustrativos, levam à Biblioteca e não exibem métricas.
 * Só entra no pacote quando o build recebe VITE_HOME_DEMO=1 (docker-compose.stage.yml).
 */
import cardFeRazao from './img/card-fe-razao.webp'
import cardFeRiqueza from './img/card-fe-riqueza-sofrimento.webp'
import cardMundoRomano from './img/card-mundo-romano.webp'
import cardRaizes from './img/card-raizes-historicas.webp'
import carrosselRaizes from './img/carrossel-raizes-historicas.webp'
import maisProsperidade from './img/mais-lidos-prosperidade.webp'
import maisRaizes from './img/mais-lidos-raizes.webp'
import maisFeRiqueza from './img/mais-lidos-fe-riqueza.webp'
import recAntiguidade from './img/recente-antiguidade.webp'
import recFeRiqueza from './img/recente-fe-riqueza-sofrimento.webp'
import recLeitura from './img/recente-leitura-escrituras.webp'
import recTradicoes from './img/recente-tradicoes-cristas.webp'
import temaProsperidade from './img/tema-teologia-prosperidade.webp'
import temaReforma from './img/tema-reforma-protestante.webp'
import temaPrimitivo from './img/tema-cristianismo-primitivo.webp'
import artFeRiqueza from './img/artigo-fe-riqueza-sofrimento.webp'
import artRaizes from './img/artigo-raizes-historicas.webp'
import artProsperidade from './img/artigo-teologia-prosperidade.webp'
import descBiblicos from './img/descoberta-estudos-biblicos.webp'
import descHistoria from './img/descoberta-historia-cristianismo.webp'
import destProsperidade from './img/tema-destaque-prosperidade.webp'
import destReforma from './img/tema-destaque-reforma.webp'
import eventoRomano from './img/evento-mundo-romano.webp'
import eventoConcilios from './img/evento-concilios.webp'
import eventoReforma from './img/evento-reforma.webp'
import { perAgostinho, perAquino, perCalvino, perLutero, portraitInfo } from './portraits'
import linhaTempo from './img/linha-do-tempo.webp'
import docDestaque from './img/documentos-destaque.webp'
import docCartas from './img/documentos-cartas.webp'
import docTextos from './img/documentos-textos.webp'
import bibCristianismo from './img/bibliografia-historia-cristianismo.webp'
import bibTeologia from './img/bibliografia-introducao-teologia.webp'
import bibInterpretacao from './img/bibliografia-interpretacao.webp'
import bibCivilizacoes from './img/bibliografia-civilizacoes.webp'

const img = (url, width, height, alt = '', position) => ({ url, width, height, alt, position, srcset: portraitInfo(url).srcset })

// Imagem original da Hero (1815 px): fonte em alta resolução do recorte usado no destaque do PDF.
const HERO = { url: '/hero/hero-1600.webp', srcset: '/hero/hero-1024.webp 1024w, /hero/hero-1600.webp 1600w, /hero/hero-1815.webp 1815w', width: 1815, height: 866, alt: '', position: 'center 52%' }

const CAT = {
  teologia: { name: 'Teologia', slug: 'teologia' },
  biblicos: { name: 'Estudos Bíblicos', slug: 'estudos-biblicos' },
  igreja: { name: 'História da Igreja', slug: 'historia-da-igreja' },
  geral: { name: 'História Geral', slug: 'historia-geral' },
}
const theme = (name, category) => ({ name, category })

// Datas de published_at nos itens demonstrativos: apenas ilustrativas do ensaio; em produção a data vem do campo real `published_at` da API.
// Artigos do PDF. `real` = slug existente no ensaio (dados reais mesclados em tempo de execução).
const ARTICLES = {
  prosperidade: { real: 'teologia-da-prosperidade-1', title: 'Teologia da prosperidade: o que é e por que estudá-la?', excerpt: 'Uma introdução criteriosa às perguntas centrais do tema.', theme: theme('Teologia da Prosperidade', CAT.teologia) },
  raizes: { real: 'teologia-da-prosperidade-2', title: 'As raízes históricas do evangelho da prosperidade', excerpt: 'Conheça o contexto histórico dessa corrente.', theme: theme('Teologia da Prosperidade', CAT.teologia) },
  feRiqueza: { real: 'teologia-da-prosperidade-3', title: 'Fé, riqueza e sofrimento à luz das Escrituras', excerpt: 'Uma reflexão à luz do testemunho bíblico.', theme: theme('Teologia da Prosperidade', CAT.teologia) },
  mundoRomano: { title: 'O mundo romano e o cristianismo', excerpt: 'Conheça as relações entre cultura, fé e sociedade.', theme: theme('Cristianismo primitivo', CAT.geral) },
  feRazao: { title: 'Fé e razão na tradição cristã', excerpt: 'Reflexões sobre conhecimento e pensamento cristão.', theme: theme('Pensamento cristão', CAT.teologia) },
  leitura: { published_at: '2026-08-15T12:00:00-03:00', title: 'A leitura das Escrituras e seu contexto', excerpt: 'Princípios de leitura e contexto dos textos bíblicos.', theme: theme('Interpretação bíblica', CAT.biblicos) },
  tradicoes: { published_at: '2026-08-10T12:00:00-03:00', title: 'Tradições e pensamento cristão', excerpt: 'Como as tradições cristãs se formaram e se transmitiram.', theme: theme('Tradições cristãs', CAT.igreja) },
  antiguidade: { published_at: '2026-08-05T12:00:00-03:00', title: 'Cultura e sociedade na Antiguidade', excerpt: 'Instituições, costumes e mentalidades do mundo antigo.', theme: theme('Mundo antigo', CAT.geral) },
}

/** Módulos futuros (PDF, páginas 6–8): exibidos na Home do ensaio enquanto as páginas próprias não existem. */
export const FUTURE_MODULES = {
  people: [
    { name: 'Martinho Lutero', to: '/personagens/martinho-lutero', context: 'Reforma Protestante', image: img(perLutero, 382, 270, 'Retrato ilustrativo de Martinho Lutero', 'center 30%') },
    { name: 'João Calvino', to: '/personagens/joao-calvino', context: 'Reforma Protestante', image: img(perCalvino, 382, 270, 'Retrato ilustrativo de João Calvino', 'center 30%') },
    { name: 'Agostinho de Hipona', to: '/personagens/agostinho-de-hipona', context: 'Cristianismo antigo', image: img(perAgostinho, 382, 270, 'Retrato ilustrativo de Agostinho de Hipona', 'center 30%') },
    { name: 'Tomás de Aquino', to: '/personagens/tomas-de-aquino', context: 'Pensamento medieval', image: img(perAquino, 382, 270, 'Retrato ilustrativo de Tomás de Aquino', 'center 30%') },
  ],
  events: {
    main: { kicker: 'Evento em destaque', title: 'O mundo romano e os primeiros séculos do cristianismo', cta: 'Explorar contexto histórico', ctaStyle: 'link', to: '/eventos/o-mundo-romano-e-o-cristianismo', image: img(eventoRomano, 965, 295, 'Arcos romanos ao entardecer, com o Coliseu ao fundo (ilustração)') },
    side: [
      { title: 'Concílios e formação das tradições cristãs', cta: 'Conhecer evento', to: '/eventos/concilios-cristaos', image: img(eventoConcilios, 162, 131) },
      { title: 'Reforma e transformações religiosas', cta: 'Conhecer evento', to: '/eventos/reforma-protestante', image: img(eventoReforma, 162, 131) },
    ],
  },
  timeline: {
    image: img(linhaTempo, 600, 417, 'Arcos de construção antiga ao pôr do sol (ilustração)'),
    periods: [
      { name: 'Antiguidade', text: 'Origens e contextos', to: '/linha-do-tempo?ate=500' },
      { name: 'Idade Média', text: 'Tradições e pensamento', to: '/linha-do-tempo?de=501&ate=1500' },
      { name: 'Reforma', text: 'Debates e movimentos', to: '/linha-do-tempo?de=1501&ate=1650' },
      { name: 'Modernidade', text: 'Novas perspectivas' },
    ],
  },
  glossary: {
    main: { term: 'Hermenêutica', slug: 'hermeneutica', text: 'Princípios e métodos de interpretação de textos, especialmente das Escrituras.' },
    side: [
      { term: 'Patrística', slug: 'patristica', text: 'Estudos dos autores cristãos antigos' },
      { term: 'Exegese', slug: 'exegese', text: 'Interpretação e análise de textos' },
      { term: 'Concílio', slug: 'concilio', text: 'Assembleias e decisões eclesiásticas' },
    ],
  },
  documents: {
    main: { kicker: 'Fonte em destaque', title: 'A história em suas fontes', text: 'Documentos contextualizados, com referências, autoria e notas editoriais.', cta: 'Explorar documentos', to: '/documentos', image: img(docDestaque, 979, 420, 'Pergaminho com selo de cera sobre mesa de estudo (ilustração)') },
    side: [
      { title: 'Cartas e testemunhos', text: 'Contexto, autoria e transmissão', cta: 'Consultar fonte', to: '/documentos/cartas-historicas', image: img(docCartas, 175, 163) },
      { title: 'Textos e tradições', text: 'Fontes primárias comentadas', cta: 'Consultar fonte', to: '/documentos/textos-cristaos-antigos', image: img(docTextos, 175, 163) },
    ],
  },
  books: [
    { title: 'História do cristianismo', area: 'História da Igreja', image: img(bibCristianismo, 125, 251, 'Capa ilustrativa (não é a capa de uma obra publicada)') },
    { title: 'Introdução à teologia', area: 'Teologia', image: img(bibTeologia, 125, 251, 'Capa ilustrativa (não é a capa de uma obra publicada)') },
    { title: 'Princípios de interpretação', area: 'Estudos Bíblicos', image: img(bibInterpretacao, 125, 251, 'Capa ilustrativa (não é a capa de uma obra publicada)') },
    { title: 'História das civilizações', area: 'História Geral', image: img(bibCivilizacoes, 125, 251, 'Capa ilustrativa (não é a capa de uma obra publicada)') },
  ],
}

/** Monta os dados da pré-visualização a partir dos dados reais (para as métricas dos artigos reais). */
export function buildHomeModel({ featured, latest = [], mostRead = [], themes = [] }) {
  const real = new Map([...latest, ...mostRead, ...(featured ? [featured] : [])].map(item => [item.slug, item]))
  let demoId = -1
  const article = (key, image) => {
    const base = ARTICLES[key]
    const found = base.real && real.get(base.real)
    if (found) return { ...found, title: base.title, excerpt: found.excerpt || base.excerpt, theme: found.theme || base.theme, cover_image: image, saved: found.saved }
    // Item ilustrativo: sem número, sem métricas inventadas e com destino existente (Biblioteca).
    return { id: demoId--, slug: `modelo-${key}`, href: '/artigos', title: base.title, excerpt: base.excerpt, theme: base.theme, published_at: base.published_at, article_number: null, reading_time: null, views: null, cover_image: image, demo: true }
  }
  const realTheme = themes.find(item => item.slug === 'teologia-da-prosperidade')
  const demoTheme = (name, category, description, image) => ({ id: name, slug: `modelo-${name}`, href: '/temas', name, category, description, article_count: null, cover_image: image })

  return {
    featured: article('prosperidade', HERO),
    composed: {
      carousel: [
        article('raizes', img(carrosselRaizes, 590, 361)),
        article('feRiqueza', img(docDestaque, 979, 420, '', 'center 40%')),
        article('mundoRomano', img(eventoRomano, 965, 295, '', '72% center')),
        article('feRazao', img(temaReforma, 518, 292)),
        article('antiguidade', img(linhaTempo, 600, 417)),
      ],
      latest: [
        article('feRiqueza', img(recFeRiqueza, 112, 81)),
        article('leitura', img(recLeitura, 112, 81)),
        article('tradicoes', img(recTradicoes, 112, 81)),
        article('antiguidade', img(recAntiguidade, 112, 81)),
      ],
      complement: [
        article('raizes', img(cardRaizes, 470, 156)),
        article('feRiqueza', img(cardFeRiqueza, 470, 156)),
        article('mundoRomano', img(cardMundoRomano, 470, 156)),
        article('feRazao', img(cardFeRazao, 470, 156)),
      ],
      mostRead: [
        article('prosperidade', img(maisProsperidade, 112, 81)),
        article('raizes', img(maisRaizes, 112, 81)),
        article('feRiqueza', img(maisFeRiqueza, 112, 81)),
      ],
      recent: [
        article('feRiqueza', img(artFeRiqueza, 518, 173)),
        article('raizes', img(artRaizes, 518, 173)),
        article('prosperidade', img(artProsperidade, 518, 173)),
      ],
    },
    themes: [
      { ...(realTheme || demoTheme('Teologia da Prosperidade', CAT.teologia, '', null)), description: 'Uma análise bíblica, histórica e pastoral das origens, argumentos e efeitos da teologia da prosperidade.', cover_image: img(temaProsperidade, 518, 292) },
      demoTheme('Reforma Protestante', CAT.igreja, 'Estudos sobre contextos, debates e transformações da tradição cristã.', img(temaReforma, 518, 292)),
      demoTheme('Cristianismo primitivo', CAT.igreja, 'Conheça as origens das comunidades cristãs e seu contexto histórico.', img(temaPrimitivo, 518, 292)),
      demoTheme('O mundo romano', CAT.geral, 'Cultura, poder e fé nos primeiros séculos da era cristã.', img(eventoRomano, 965, 295, '', '75% center')),
    ],
    discover: [
      { href: '/artigos?categoria=estudos-biblicos', kicker: 'Áreas de conhecimento', title: 'Estudos bíblicos e interpretação das Escrituras', cover_image: img(descBiblicos, 112, 78) },
      { href: '/artigos?categoria=historia-da-igreja', kicker: 'Áreas de conhecimento', title: 'História, fontes e contexto do cristianismo', cover_image: img(descHistoria, 112, 78) },
      { href: '/artigos?categoria=historia-geral', kicker: 'Áreas de conhecimento', title: 'Civilizações, culturas e acontecimentos históricos', cover_image: img(recAntiguidade, 112, 81) },
    ],
    featuredThemes: [
      { ...(realTheme || { slug: 'modelo-prosperidade', href: '/temas' }), name: 'Teologia da Prosperidade', category: CAT.teologia, article_count: null, cover_image: img(destProsperidade, 112, 78) },
      { slug: 'modelo-reforma', href: '/temas', name: 'Reforma Protestante', category: CAT.igreja, article_count: null, cover_image: img(destReforma, 112, 78) },
      { slug: 'modelo-primitivo', href: '/temas', name: 'Cristianismo primitivo', category: CAT.igreja, article_count: null, cover_image: img(temaPrimitivo, 518, 292) },
    ],
    future: FUTURE_MODULES,
  }
}
