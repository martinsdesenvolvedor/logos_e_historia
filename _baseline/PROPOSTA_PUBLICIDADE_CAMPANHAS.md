# Proposta — Gerenciador de publicidade, campanhas e rodízio (migration aditiva)

Status: **AGUARDANDO AUTORIZAÇÃO**. Nada foi aplicado. Data: 09/12/2026. Ambiente: ensaio 8089 / banco `logos_stage`.

## 1. Auditoria (Fase A)
Existe apenas `articles.AdPlacement` (migration 0011+): posição com chave, formato, dimensões, dispositivos, prioridade, `min_content`,
ativação. É **somente reserva visual** ("Espaço reservado"/"Publicidade"); não há anunciante, campanha, peça (imagem/URL), configuração por
dispositivo nem métrica. 57 chaves catalogadas em `ad_positions.py` (ensaio: 19 ativas). Painel: `AdPlacementsPage` (`/painel-admin/publicidade`),
API `admin/ads/` (lista + PATCH), pública `/api/ads/?pagina=` (`public_ads_for`). Frontend: `AdSlot` (Editorial.jsx), `adPolicy.js` (densidade,
`planInArticle` com 800/1600/2500 fixos via `min_content`), `useAdPlan`. Mídia: `MediaAsset` (somente WebP processado, hash único). Permissões:
Django (`articles.view_adplacement` etc.) mapeadas em `MODULES`. Fuso `America/Sao_Paulo`, `USE_TZ=True`. Cache: `default` LocMem (por processo) e
`ratelimit` em arquivo (compartilhado no contêiner).

**Reaproveitado:** `AdPlacement` (posições, formatos, dispositivos, ativação, prioridade — intactos), `MediaAsset` (upload, WebP, otimização, reuso,
sem SVG), `AdSlot`/`adPolicy`, permissões e `AdminMixin`, rota/menu `publicidade` (vira abas, sem novo item de menu).
**Falta (exige tabelas):** anunciantes, campanhas, peças, configurações por dispositivo, métricas agregadas.

## 2. Estrutura proposta (somente tabelas NOVAS; nenhuma tabela existente é alterada)
Migration única `articles/00NN_publicidade_campanhas` (hoje seria **0019**; se a migration acadêmica for autorizada antes, esta vira 0020 — são
independentes entre si).

| Modelo | Campos principais | Constraints / índices |
|---|---|---|
| `Advertiser` | name, trade_name, contact_name, email, phone, website, notes, active, created/updated | índice em name |
| `AdCampaign` | name, advertiser (FK `PROTECT`, null), kind (externo/livro/editora/livraria/curso/próprio/ebook/afiliado/institucional), description, state manual (rascunho/ativa/pausada/arquivada), starts_at, ends_at (null = permanente), priority (1–5), weight (1–100), everywhere (bool), modules (JSON), placements (M2M → `AdPlacement`), show_desktop/tablet/mobile, notes | CHECK ends_at > starts_at; CHECK weight 1–100; índice (state, starts_at, ends_at) |
| `AdCreative` | campaign (FK `PROTECT`), name, image_desktop / image_tablet / image_mobile (FK `MediaAsset` `PROTECT`; tablet/mobile opcionais), target_url, alt_text, title, weight (1–100), active | CHECK weight; `PROTECT` impede apagar imagem em uso |
| `AdSettings` | singleton pk=1; `inarticle` JSON {desktop,tablet,mobile:{enabled,first,gap,max}} validado no backend; metrics_enabled | CHECK pk=1 |
| `AdMetricDaily` | date, creative (FK `PROTECT`), campaign (FK `PROTECT`), placement_key, module, device, impressions, visible_impressions, clicks (contadores agregados) | UNIQUE (date, creative, placement_key, device); índices por data/campanha |

Situação efetiva (agendada/ativa/encerrada) é **calculada** pelas datas e pelo estado manual — sem tarefa agendada.
Dados administrativos de anunciantes nunca saem na API pública. Sem armazenar binários no PostgreSQL (apenas FKs para `MediaAsset`).
Sem IP, sem cookie, sem identificador de visitante nas métricas.

## 3. Rodízio (regra documentada)
Elegível = anunciante ativo + campanha efetivamente ativa no instante + peça ativa com imagem + posição ativa/autorizada + módulo/dispositivo
permitidos + formato compatível (peça vertical não vai em posição horizontal; usa a versão do dispositivo ou a imagem única). Dentro do grupo
elegível: **prioridade** define faixas; a faixa mais alta recebe ~85 % das oportunidades e as demais dividem ~15 % (nunca zera as menores);
**peso** divide proporcionalmente dentro da faixa (1/1/2/1 → 20/20/40/20 %). Seleção determinística por navegação (semente aleatória em memória do
SPA, sem cookie), estável durante a leitura, sem repetir peça/campanha na mesma página quando houver alternativa; poucas campanhas → menos anúncios.
`/api/ads/?pagina=` ganha o campo `creative` por posição (mesmo endpoint, sem sistema paralelo).

## 4. Métricas e cliques
Impressão = anúncio ≥50 % visível por ≥1 s (IntersectionObserver) — "oportunidade" (resposta da API) nunca conta. Token assinado e de curta
validade por (navegação, posição); deduplicação pelo cache de arquivo compartilhado; limite por IP apenas em memória do throttle (não gravado);
pré-visualização administrativa e StrictMode não contam. Clique: `/api/ads/click/<token>/` redireciona **somente** ao `target_url` cadastrado
(`rel="sponsored noopener"`). Estatísticas próprias do portal (não certificadas). Sem receita/cobrança. Sem GA4. Revisão jurídica (LGPD) antes da produção.

## 5. Posições internas dos artigos
Identificadores existentes preservados (`article-02..04`); acrescentar **`article-07` a `article-12`** (dados, não esquema; formato in-article,
criadas desativadas) para chegar a 9 anúncios no desktop. Os limites 800/1600/2500 deixam de valer: passam a vir de `AdSettings`.

## 6. Compatibilidade, backup e rollback
- Impacto: zero em registros existentes (somente CREATE TABLE).
- Antes: `pg_dump` validado (`pg_restore --list`) + imagens `stage-20261209-pre-publicidade` (backend/frontend).
- Rollback: reverter imagens + `migrate articles <migration anterior>` (descarta só as tabelas novas) ou restaurar o dump.
- Sem a migration o novo código não é publicado no 8089 (permanece o atual).

## 7. Pendências separadas
Migration acadêmica (`PROPOSTA_REFERENCIAS_ACADEMICAS.md`) permanece NÃO autorizada.
