/**
 * Retratos históricos dos personagens do modelo demonstrativo (somente ensaio). Obras em domínio público, obtidas no
 * Wikimedia Commons a partir de acervos identificados; recorte na proporção dos cards (382:270) preservando o rosto,
 * com variantes de 400, 800 e 1200 px para o srcset. Procedência completa em _baseline/retratos/PROCEDENCIA.md.
 */
import lutero400 from './img/retratos/personagem-martinho-lutero-400.webp'
import lutero800 from './img/retratos/personagem-martinho-lutero-800.webp'
import lutero1200 from './img/retratos/personagem-martinho-lutero-1200.webp'
import calvino400 from './img/retratos/personagem-joao-calvino-400.webp'
import calvino800 from './img/retratos/personagem-joao-calvino-800.webp'
import calvino1200 from './img/retratos/personagem-joao-calvino-1200.webp'
import agostinho400 from './img/retratos/personagem-agostinho-hipona-400.webp'
import agostinho800 from './img/retratos/personagem-agostinho-hipona-800.webp'
import agostinho1200 from './img/retratos/personagem-agostinho-hipona-1200.webp'
import aquino400 from './img/retratos/personagem-tomas-aquino-400.webp'
import aquino800 from './img/retratos/personagem-tomas-aquino-800.webp'
import aquino1200 from './img/retratos/personagem-tomas-aquino-1200.webp'

const entry = (u400, u800, u1200, alt, credit, kind_label) => ({ url: u800, srcset: `${u400} 400w, ${u800} 800w, ${u1200} 1200w`, alt, credit, kind_label })
const BY_URL = Object.fromEntries([
  entry(lutero400, lutero800, lutero1200, 'Martinho Lutero, retrato por Lucas Cranach, o Velho (1528)', 'Lucas Cranach, o Velho, 1528 · Kunstsammlungen der Veste Coburg · domínio público (Wikimedia Commons)', 'Retrato de época'),
  entry(calvino400, calvino800, calvino1200, 'João Calvino, retrato de autor anônimo (c. 1550)', 'Autor anônimo (França), c. 1550 · Museum Catharijneconvent, Utrecht · domínio público (Wikimedia Commons)', 'Retrato de época'),
  entry(agostinho400, agostinho800, agostinho1200, 'Santo Agostinho, pintura de Philippe de Champaigne (c. 1645–1650)', 'Philippe de Champaigne, c. 1645–1650 · Los Angeles County Museum of Art · domínio público (Wikimedia Commons)', 'Representação artística posterior'),
  entry(aquino400, aquino800, aquino1200, 'São Tomás de Aquino, detalhe de pintura de Carlo Crivelli (1476)', 'Carlo Crivelli, 1476 (detalhe) · National Gallery, Londres · domínio público (Wikimedia Commons)', 'Representação artística posterior'),
].map(item => [item.url, item]))

export const perLutero = lutero800
export const perCalvino = calvino800
export const perAgostinho = agostinho800
export const perAquino = aquino800

/** srcset, texto alternativo, crédito e natureza da imagem para um retrato (vazio para outras imagens). */
export const portraitInfo = url => BY_URL[url] || {}
