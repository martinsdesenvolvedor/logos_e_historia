# Proposta de migration — Referências acadêmicas (NÃO APLICADA; aguarda autorização)

## O que já funciona sem migration (publicado no ensaio em 08/12/2026)
Citações (indireta, direta curta, direta longa; entre parênteses ou narrativa), notas de rodapé com
numeração automática, lista final apenas com as fontes citadas (sem repetição) e bloqueio de exclusão de
referência citada. O vínculo fica no conteúdo do artigo (`data-ref-id`).

Normas usadas: ABNT NBR 10520:2023 (citações) e NBR 6023:2025 (referências), conforme guias de bibliotecas
universitárias (o texto oficial da ABNT é pago e não foi consultado).

## O que exige migration `0019`

### 1. Campos novos em `AcademicReference` (todos opcionais)
| Campo | Tipo | Para quê |
|---|---|---|
| `subtitle` | texto, até 300 | subtítulo fora do destaque (hoje: “Título: subtítulo” no mesmo campo) |
| `translator` | texto, até 300 | “Tradução …” após o título |
| `isbn` | texto, até 20 | livros e e-books |

Todos com `blank=True, db_default=""`: o valor padrão fica no banco, então a imagem anterior do backend
continua funcionando mesmo depois da migration.

### 2. Tipos novos em `kind`
`ebook` (livro digital) e `bible` (fonte bíblica, com chamada “(Bíblia, Jo 3,16)”). Só mudam as opções;
nenhuma coluna é alterada. Documentos em PDF continuam como `document` com endereço eletrônico.

### 3. Opcional: tabela `ArticleReference`
`article` (FK, apaga junto), `reference` (FK protegida), único por par; preenchida ao salvar o artigo a
partir do texto. Ganho: proteção contra exclusão garantida pelo banco e “onde esta obra é citada” sem
varrer o conteúdo. Não é necessária para o funcionamento atual.

## Impacto nos artigos existentes
Nenhum conteúdo é alterado. O campo lateral “Fontes e referências (texto simples)” e o bloco manual
“Referências” permanecem como estão: não há conversão automática nem junção por semelhança de título.
Referências já cadastradas ficam com os campos novos vazios.

## Transição sugerida (depois, com sua decisão)
1. Artigos novos usam “Citação acadêmica”; o campo lateral fica para observações livres.
2. Artigos antigos só mudam quando você os editar.
3. Retirar o campo lateral ou o bloco manual somente quando nenhum artigo os usar.

## Backup e rollback
1. Antes: `pg_dump -Fc` do `logos_stage` e conferência com `pg_restore --list`; marcar as imagens atuais.
2. Aplicar apenas no ensaio, com o serviço manual `migrate` do `docker-compose.stage.yml`.
3. Voltar: restaurar as imagens marcadas (funcionam com as colunas novas). Para remover as colunas:
   `migrate articles 0018` (apaga o que tiver sido digitado nelas).

## Nota de numeração (09/12/2026)
A migration `0019_publicidade_campanhas` (publicidade) ocupa o número 0019. Se a migration acadêmica vier a ser autorizada, ela deve
ser gerada como `0020_…` com dependência de `('articles', '0019_publicidade_campanhas')` (ou, se a acadêmica for aplicada antes,
a de publicidade é renumerada e passa a depender dela). Continua NÃO autorizada e NÃO aplicada.
