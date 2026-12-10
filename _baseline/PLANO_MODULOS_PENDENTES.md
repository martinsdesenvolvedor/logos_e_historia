# Plano técnico: módulos pendentes (Personagens, Eventos, Linha do tempo, Glossário, Documentos, Pesquisa)

Ensaio 8089 apenas. Nada foi aplicado. Este plano aguarda autorização do proprietário (migrations e permissões).

## 1. O que a auditoria encontrou

| Área | Situação atual | Como será reaproveitada |
|---|---|---|
| Conteúdo | `Category → Theme → Article` (FK PROTECT); `Article.status` com rascunho, revisão e publicado; permissão `publish_article` | Mesmo ciclo editorial e mesma permissão de publicação, uma por módulo |
| Livros | `Book` + `ArticleBook` (ordem e nota; o livro é PROTECT) | Mesmo padrão de tabela de ligação para personagens, eventos, conceitos e documentos; não haverá segundo cadastro de livros |
| Mídia | `MediaAsset` (WebP, srcset, controle de duplicidade, alt); proteção contra exclusão via `images.usage()` | Retratos e imagens via `cover_asset`; `usage()` passa a contar os novos módulos |
| Editor | TipTap + `sanitize_html` (nh3) | Biografia, contexto, causas etc. em HTML sanitizado no servidor |
| Concorrência | `expected_updated_at` → 409 `edit_conflict`; autosave do rascunho; `ArticleRevision` | Mesmo protocolo; histórico em `ContentRevision` genérico (ver 3.1) |
| Histórico | `LogEntry` (Auditoria do painel) | Toda criação, edição, publicação e exclusão registrada |
| Permissões | `AdminAccess` por método (view, add, change, delete) + `action_perms`; grupos Editor, Publicador e Moderador (`setup_admin_groups`) | Mesmo mecanismo; proposta de grupos na seção 5 |
| Pesquisa | `SearchFilter` (icontains), sem `unaccent`/`pg_trgm`; busca de livros sem acento feita em Python | Coluna `search_text` normalizada (sem acentos, minúsculas) mantida no `save()`; portável e testável. Na Etapa F, avaliar índice trigram |
| Publicidade | 52 posições; `AD_PAGES` já prevê encyclopedia, characters, events, timeline, glossary e documents, sem posições cadastradas | Novas posições inativas criadas por migration de dados, uma por módulo |
| Home | `HomeFutureModules` (modelo do ensaio) com personagens, eventos, linha do tempo, glossário e documentos | Mesma técnica da Bibliografia: dados reais quando houver; sem dados, a seção some do público |
| Imagens | `demo/img`: Lutero, Calvino, Agostinho, Aquino, três eventos, três documentos, linha do tempo; o PDF novo traz 61 imagens embutidas | Reaproveitadas na pré-visualização do ensaio, sem gravar no banco |

## 2. Princípios

- Um único padrão administrativo:
  - **Backend:** um `EditorialEntryViewSet` genérico (lista, filtros, ordenação, paginação, status, publicação, destaque, autosave, conflito, revisões, auditoria), especializado por módulo em poucas linhas.
  - **Frontend:** uma `EntryListPage` + um `EntryEditor` genéricos, configurados por módulo, e um `RelationsEditor` genérico, que generaliza o "+ Adicionar referência" da Bibliografia.
- Relacionamentos com integridade referencial real: tabelas de ligação tipadas (FK dos dois lados, `order`, `note`, `UniqueConstraint`), sem GenericForeignKey. Leitura pública com `Prefetch` filtrado por publicados, sem N+1.
- Datas históricas sem `DateField`:
  - Campos `year` (sem ano zero; negativo = a.C.), `month`, `day` e `precision` (dia, mês, ano, década, século, aproximado, desconhecido).
  - `sort_key` inteiro indexado para a ordem cronológica correta, inclusive a.C.
  - Rótulo gerado ("c. 354 d.C.", "séc. IV a.C.") e rótulo manual opcional.
  - Registro sem data conhecida não entra na cronologia.
- Conteúdo demonstrativo apenas na pré-visualização do ensaio (`VITE_HOME_DEMO`), nunca gravado no banco.

## 3. Modelagem por migration (todas aditivas)

### 0012 — Fundação da Enciclopédia + Personagens (Etapa A)

- **`HistoricalPeriod`:** nome, slug, ordem, ano inicial e final, descrição, imagem. Usado por personagens, eventos, documentos e linha do tempo.
- **`KnowledgeArea`:** nome, slug, ordem. Área de atuação (personagens) e área do glossário.
- **`AcademicReference`:**
  - Campos: tipo (livro, capítulo, artigo, fonte primária, documento, página web), autores, título, edição, editora, ano, volume, páginas, DOI ou URL, data de acesso, `is_primary_source`, complemento.
  - É reutilizada por todos os módulos.
  - Separada do `Book` comercial: livro com link de afiliado nunca vira fonte citada automaticamente.
- **`ContentRevision`:** histórico genérico (tipo, id, snapshot JSON, autor, data). Não toca em `ArticleRevision`.
- **`Person`:**
  - Identificação: nome, nomes alternativos, slug, `cover_asset`, alt e crédito da imagem.
  - Textos: apresentação; biografia, contexto, pensamento, contribuições, obras e legado (HTML sanitizado).
  - Datas: nascimento e morte (campos históricos acima).
  - Lugares e classificação: local de nascimento e de morte, contexto geográfico, período (FK) e áreas (M2M).
  - Controle: status, destaque, `published_at`, `search_text`.
- **Ligações:** `PersonArticle`, `PersonTheme`, `PersonRelation` (personagem ↔ personagem), `PersonBook`, `PersonReference` (com localizador e página).
- **Permissão personalizada:** `publish_person`.

### Migrations seguintes

| Migration | Módulo | Conteúdo |
|---|---|---|
| 0013 | Eventos | `Event` (tipo, período, datas inicial e final com precisão, local, contexto, causas, desenvolvimento, consequências, relevância) + `EventPerson`, `EventArticle`, `EventBook`, `EventReference` + `publish_event`. A ligação com documentos entra na 0016. |
| 0014 | Linha do tempo | `TimelineEntry`: aponta para um `Event` ou `Person` existente (sem recadastro), ou é um marco complementar com data própria e referência obrigatória. Campos: visível, ordem entre simultâneos. |
| 0015 | Glossário | `GlossaryTerm` (termo, alternativos, sinônimos, categoria, área, imagem, definição breve e completa, etimologia opcional, contexto, aplicação, exemplos) + `TermRelation`, `TermArticle`, `TermBook`, `TermReference`. |
| 0016 | Documentos | `HistoricalDocument` (título e título original, autoria atribuída, datas, tipo, idioma, natureza da imagem: original, reprodução, fac-símile ou ilustração contextual; procedência, acervo, edição, fonte original, direitos, licença, transcrição, tradução, notas) + `DocumentFile` (só PDF, limite de tamanho, verificação de assinatura, sem HTML ou executáveis, download só se a licença permitir) + ligações com artigos, personagens, eventos, livros e referências. |
| 0017 | Publicidade | Posições publicitárias inativas para as novas páginas (970×90 entre seções e nas grades; nenhuma em documentos originais, citações ou referências). |
| Etapa F | Pesquisa | Sem modelo novo. Endpoint unificado com contagens reais por tipo; índices (e, se compensar, `pg_trgm`) numa migration própria, apresentada antes. |

## 4. Páginas públicas

| Rota | Referência |
|---|---|
| `/personagens` e `/personagens/:slug` | PDF p. 1–2 |
| `/eventos` e `/eventos/:slug` | PDF p. 3–4 |
| `/linha-do-tempo` | PDF p. 5 |
| `/glossario` e `/glossario/:slug` | PDF p. 6–7 |
| `/documentos-historicos` e `/documentos-historicos/:slug` | PDF p. 8–9 |
| `/pesquisa` | PDF p. 10 (o botão Pesquisar da navbar passa a abrir essa página; `/artigos?search=` continua funcionando) |

Nenhuma dessas rotas conflita com as existentes.

## 5. Permissões (precisa de autorização: altera `setup_admin_groups`)

| Grupo | Personagens, eventos, linha do tempo, glossário e documentos | Períodos, áreas e referências acadêmicas | Livros |
|---|---|---|---|
| Editor | ver, criar, editar rascunho, associar relações | ver; criar e editar referências | só pesquisar e associar (sem mudança) |
| Publicador | o do Editor + publicar, despublicar e excluir | criar e editar períodos e áreas | sem mudança |
| Moderador | nada | nada | nada |
| Administrador | tudo | tudo | tudo |

## 6. Ordem e dependências

A (fundação + Personagens) → B (Eventos: usa Person) → C (Linha do tempo: usa Event e Person) → D (Glossário: usa Area e Reference) → E (Documentos: usa Person e Event) → F (Pesquisa: usa todos).

Cada etapa segue a mesma sequência:
1. Backup validado do banco do ensaio.
2. Migration.
3. Backend e testes próprios.
4. Painel.
5. Páginas públicas.
6. Integração com a Home.
7. Navbar e rodapé.
8. Capturas comparadas ao PDF.
9. Relatório de 10 itens.

## 7. Proposta à parte (não será implementada agora): notas e citações no TipTap

Extensão `citation` no TipTap: um nó inline que referencia `AcademicReference` pelo id, com página ou localizador. Na renderização, gera a numeração das notas e a lista "Fontes citadas". O sanitizador passa a aceitar só esse nó, com atributos validados. Os artigos existentes não mudam.

## 8. Integrações futuras (registradas em 07/12/2026; NÃO iniciadas)

- Google Analytics 4.
- Google reCAPTCHA no formulário de contato.
- Amazon SES via SMTP.
- Gerenciamento de consentimento e privacidade.
- Notificações de novas publicações por e-mail.

Prioridade do momento: finalizar o Lógos & História antes de retomar o HORVIUM com o Codex.
