# Proposta (NÃO aplicada) — configuração manual dos módulos editoriais da Home

Situação atual: `HomeSettings` só persiste `featured_article` e `updated_at`. Os módulos
"Estudos selecionados", "Últimos artigos publicados" e "Mais lidos" usam composição automática
determinística (frontend `lib/editorial.js > composeHome`, dados de `GET /api/editorial/`).

Campos propostos em `HomeSettings` (migração 0011, somente com autorização):

| Campo | Tipo | Padrão |
|---|---|---|
| carousel_enabled | Boolean | True |
| carousel_mode | Char choices auto/manual | auto |
| carousel_articles | M2M Article via tabela ordenada (position) | vazio |
| carousel_size | PositiveSmallInteger 3–5 | 5 |
| latest_enabled | Boolean | True |
| latest_size | PositiveSmallInteger 3–5 | 4 |
| most_read_enabled | Boolean | True |
| most_read_size | PositiveSmallInteger 3–5 | 3 |

Regras: em modo manual, apenas artigos publicados; despublicados são ignorados e o carrossel
completa com a seleção automática; o destaque nunca se repete. Migração reversível, padrões
reproduzem o comportamento atual (sem mudança visual ao aplicar).
