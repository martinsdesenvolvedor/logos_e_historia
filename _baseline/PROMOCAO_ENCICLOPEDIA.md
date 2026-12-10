# Enciclopédia (Personagens e Eventos) — registro para promoção reproduzível

Situação em 04/12/2026: aplicado somente no ensaio 8089 (banco `logos_stage`, rede `logos_stage_net`, volume `logos_stage_pgdata`).
O operacional 8088 permanece na migration `0006`.

## 1. Correção anterior da migration 0012 (Etapa A)

- A `0012_encyclopedia_people` foi aplicada no ensaio com uma operação `RunPython` que semeava as posições publicitárias `characters-01..03`.
- Na regressão completa, essa semeadura alterou a contagem de posições criadas por migrations e quebrou dois testes de `test_home`.
- O `RunPython` foi então removido do arquivo da 0012, **depois de ela já ter sido aplicada no ensaio**. O esquema (tabelas, índices e restrições) não mudou: só a semeadura de dados saiu da migration.
- No ensaio, as posições `characters-01..03` já existiam e continuam iguais. Num banco novo, elas passam a ser criadas pelo catálogo idempotente descrito abaixo.
- Regra adotada desde então, por orientação do responsável: migrations já aplicadas não são mais alteradas retroativamente. Qualquer correção vai numa migration complementar.

## 2. Catálogo publicitário idempotente (sem semeadura em migrations estruturais)

- Fonte única: `MODULE_POSITIONS` em `backend/articles/ad_positions.py`. Hoje contém `characters-01..03` e `events-01..03`.
- Comando: `python manage.py setup_module_ads`. Ele usa `get_or_create`, cria só as chaves que faltam (sempre **desativadas**), não altera posições existentes e informa as criadas (ou "nenhuma (já existiam)").
- Pode ser executado quantas vezes for preciso.

## 3. Migration 0013 (Etapa B — Eventos históricos)

- Puramente aditiva: cria `Event`, `EventPerson`, `EventArticle`, `EventTheme`, `EventRelation`, `EventBook` e `EventReference`, mais dois índices e sete restrições.
- Nenhuma tabela existente é alterada. Não há `RunPython`.
- A reversão (`migrate articles 0012`) foi testada apenas em banco SQLite descartável: migrate → 0012 → migrate, sem diferenças (`makemigrations --check`).
- Backup do ensaio antes da aplicação:
  - arquivo: `stage_backups/stage-db-20261204-1732-pre-0013-eventos.dump`;
  - formato: `pg_dump -Fc`;
  - validação: `pg_restore --list` lista 38 TABLE DATA;
  - SHA-256: `7ed795ab30fe727d32e00fdad2ff0c1051dedb4461a82e9602cc4e1f6d362122`.
- Imagens preservadas: `logos-historia-backend:stage-20261204-1732-pre-0013` e `logos-historia-frontend:stage-20261204-1732-pre-0013`.

## 4. Sequência para promover a outro ambiente (quando autorizado)

1. Fazer um backup validado do banco de destino (`pg_dump -Fc` + `pg_restore --list` + SHA-256) e marcar as imagens atuais.
2. Inspecionar o plano: `python manage.py migrate --plan`. Devem aparecer somente as migrations esperadas.
3. Aplicar as migrations: `python manage.py migrate`.
4. Atualizar os grupos de permissões: `python manage.py setup_admin_groups`. Isso inclui `view/add/change_event` para o Editor e `publish_event` para o Publicador.
5. Criar o catálogo de posições: `python manage.py setup_module_ads`. Resultado esperado: 9 posições novas (`characters-01..03`, `events-01..03`, `timeline-01`, `glossary-01`, `documents-01`), todas desativadas. Em seguida, `python manage.py setup_document_types` (19 tipos de documento, idempotente).
6. Conferir as contagens de artigos, livros, links de afiliado e posições (total e ativas) antes e depois. Só as posições novas podem variar.
7. Reverter, se necessário: restaurar o backup e voltar às imagens marcadas. Testes de reversão destrutivos só em banco descartável.

Os dados demonstrativos dos módulos nunca vão para o banco. Eles existem apenas no build do ensaio (`VITE_HOME_DEMO=1`).

## 5. Etapa C — Linha do tempo (migration 0014)

- Primeira entrega sem migration (marcos derivados dos registros publicados). Imagens anteriores: `logos-historia-{backend,frontend}:stage-20261204-1807-pre-timeline`.
- Publicidade: a posição `timeline-01` está no catálogo. No ensaio, foi criada desativada (59 posições, 20 ativas).
- `0014_encyclopedia_timeline`: puramente aditiva.
  - Cria só a tabela `articles_timelineentry` (`CreateModel TimelineEntry`), com duas FKs `PROTECT` (evento ou personagem), duas restrições de verificação (tipo ↔ registro; prioridade ≤ 9), duas unicidades parciais (evento único; personagem + tipo único) e o índice `articles_tl_status_idx`.
  - Sem `RunPython` e sem alterar tabelas existentes.
  - Teste em PostgreSQL 16.15 descartável: migrate → `migrate articles 0013` → migrate, sem erros. Contêiner e rede removidos depois.
- Comportamento seguro: nenhum marco é criado automaticamente. Registros existentes e futuros só entram na linha do tempo quando alguém os adiciona (rascunho) e um Publicador autoriza.
- Backup do ensaio antes da aplicação:
  - arquivo: `stage_backups/stage-db-20261204-1854-pre-0014-timeline.dump`;
  - formato: `pg_dump -Fc`;
  - validação: `pg_restore --list` lista 46 TABLE DATA;
  - SHA-256: `7e5740e9d8ec33f2dcfb6d588c9e4fa9ecc385a92fde973f70b7193db71a67a1`.
- Imagens preservadas: `logos-historia-backend:stage-20261204-1854-pre-0014` e `logos-historia-frontend:stage-20261204-1854-pre-0014`.
- Plano inspecionado (`migrate --plan`): somente `articles.0014_encyclopedia_timeline — Create model TimelineEntry`. Aplicada no ensaio 8089.
- `setup_admin_groups`:
  - Editor recebe `view/add/change_timelineentry`.
  - Publicador também recebe `publish_timelineentry`.
  - `feature_timelineentry` e `delete_timelineentry` ficam só com o administrador.
- Contagens antes e depois (iguais): 56 artigos (44 publicados), 2 livros com links de afiliado, 59 posições (20 ativas), 0 eventos, 0 personagens, 0 marcos.
- Na promoção a outro ambiente, seguir a seção 4. O passo 2 deve listar a 0014 (e a 0012/0013, se ainda não aplicadas).

## 6. Etapa D — Glossário (migration 0015)

- `0015_encyclopedia_glossary`: puramente aditiva (8 `CreateModel`, 2 índices, 8 restrições), dependente da 0014.
  - Tabelas: `GlossaryTerm`, `GlossaryRelation` (termo ↔ termo; sem duplicidade nem autorrelação), `GlossaryArticle`, `GlossaryTheme`, `GlossaryPerson`, `GlossaryEvent`, `GlossaryBook` e `GlossaryReference` (papel, localizador/página e nota).
  - Personagens, eventos, livros e referências usam `PROTECT`; artigos e temas, `CASCADE` só no vínculo.
  - Índices `articles_gloss_status_idx` (status, sort_key) e `articles_gloss_initial_idx` (status, initial).
  - Sem `RunPython` e sem alterar tabelas existentes. `makemigrations --check`: sem alterações pendentes.
  - Teste em PostgreSQL 16.15 descartável: migrate → `migrate articles 0014` → migrate, sem erros. Contêiner e rede removidos depois.
- Backup do ensaio antes da aplicação:
  - arquivo: `stage_backups/stage-db-20261204-1917-pre-0015-glossario.dump`;
  - formato: `pg_dump -Fc`;
  - validação: `pg_restore --list` lista 47 TABLE DATA;
  - SHA-256: `1d6a03526c15f362f3528e6f26674938301fa7dfee9faa3227c0771b8bae4ddc`.
- Imagens preservadas: `logos-historia-backend:stage-20261204-1917-pre-0015` e `logos-historia-frontend:stage-20261204-1917-pre-0015`.
- Plano inspecionado (`migrate --plan`): somente as operações aditivas da `articles.0015_encyclopedia_glossary`. Aplicada no ensaio 8089.
- `setup_admin_groups`:
  - Editor recebe `view/add/change_glossaryterm` (25 permissões).
  - Publicador também recebe `publish_glossaryterm` (34 permissões).
  - `delete_glossaryterm` fica só com o administrador; a exclusão exige termo despublicado e sem termos que apontem para ele.
- `setup_module_ads`: criou `glossary-01`, desativada.
- Contagens depois: 56 artigos (44 publicados), 2 livros com links de afiliado, 60 posições (20 ativas), 0 eventos, 0 personagens, 0 marcos, 0 termos.
- Na promoção a outro ambiente, seguir a seção 4. O passo 2 deve listar a 0015 (e as anteriores ainda não aplicadas).

## 7. Etapa E — Documentos históricos (migration 0016)

- `0016_encyclopedia_documents`: puramente aditiva (10 `CreateModel`, 2 índices, 9 restrições), dependente da 0015.
  - Tabelas: `DocumentType`, `HistoricalDocument`, `DocumentRelation` (documento ↔ documento; sem duplicidade nem autorrelação), `DocumentArticle`, `DocumentTheme`, `DocumentPerson`, `DocumentEvent`, `DocumentGlossary`, `DocumentBook` e `DocumentReference` (papel, tipo de localizador, localizador e nota).
  - Personagens, eventos, termos, livros, referências, tipo, período e evento de origem usam `PROTECT`; artigos e temas, `CASCADE` só no vínculo.
  - Índices `articles_doc_status_idx` (status, sort_key) e `articles_doc_pub_idx` (status, -published_at).
  - Sem `RunPython` e sem alterar tabelas existentes. `makemigrations --check`: sem alterações pendentes.
  - Teste em PostgreSQL 16.15 descartável: migrate → `migrate articles 0015` → migrate, sem erros. Contêiner e rede removidos depois.
- **Novo volume privado** `logos_stage_documents` montado somente no backend em `/app/private_documents` (`DOCUMENT_FILES_ROOT`). Os PDFs não ficam em `/media/` (público pelo nginx) e só saem pela API depois das verificações de publicação e direitos. Na promoção, declarar o volume equivalente no compose de destino antes de subir o backend.
- nginx do frontend: `location` específica para `/api/admin/documents/<id>/file/` com `client_max_body_size 26m` (o backend limita a 25 MB e valida o PDF); o restante continua em 10 MB.
- Backup do ensaio antes da aplicação:
  - arquivo: `stage_backups/stage-db-20261204-2034-pre-0016-documentos.dump`;
  - formato: `pg_dump -Fc`;
  - validação: `pg_restore --list` lista 56 TABLE DATA;
  - SHA-256: `285040491a1cd7aba8495621feeca782270607c4c3b5eba05f1eb693dfb7e2d3` (também em `.dump.sha256`).
- Imagens preservadas: `logos-historia-backend:stage-20261204-2034-pre-0016` e `logos-historia-frontend:stage-20261204-2034-pre-0016`.
- Plano inspecionado (`migrate --plan`): somente as operações aditivas da `articles.0016_encyclopedia_documents`. Aplicada no ensaio 8089.
- `setup_admin_groups`:
  - Editor recebe `view/add/change_historicaldocument` e `view_documenttype` (29 permissões).
  - Publicador também recebe `publish_historicaldocument` (39 permissões).
  - `delete_historicaldocument` e a gestão de tipos ficam só com o administrador; a exclusão exige documento despublicado e sem documentos que apontem para ele.
- `setup_module_ads`: criou `documents-01`, desativada. `setup_document_types`: criou os 19 tipos.
- Contagens depois: 56 artigos (44 publicados), 2 livros com links de afiliado, 61 posições (20 ativas), 0 eventos, 0 personagens, 0 marcos, 0 termos, 0 documentos, 19 tipos. Operacional 8088 continua na 0006.
- Na promoção a outro ambiente, seguir a seção 4. O passo 2 deve listar a 0016 (e as anteriores ainda não aplicadas).

### 7.1 Backup e restauração do volume privado de documentos (complemento da Etapa F)

O `pg_dump` **não** inclui os PDFs: eles ficam somente no volume `logos_stage_documents`, montado no backend em `/app/private_documents`. Banco e volume devem ser copiados **juntos** (o banco guarda o nome aleatório e o SHA-256 de cada arquivo).

- Backup (o backend pode continuar no ar, porque os arquivos nunca são reescritos, apenas criados ou removidos):
  `docker run --rm -v logos_stage_documents:/d:ro -v <pasta_de_backup>:/b alpine tar czf /b/stage-documents-<AAAAMMDD-HHMM>.tar.gz -C /d .`
  Em seguida, `sha256sum` do `.tar.gz`, gravado ao lado do `.dump` do mesmo momento.
- Conferência: `tar tzf` deve listar a mesma quantidade de arquivos que `HistoricalDocument.objects.exclude(file="").count()`.
- Restauração (backend parado; somente depois de restaurar o banco do mesmo momento):
  `docker run --rm -v logos_stage_documents:/d -v <pasta_de_backup>:/b alpine sh -c "tar xzf /b/stage-documents-<…>.tar.gz -C /d"`
  Depois disso, a verificação de PDF do editor confere o SHA-256 de cada arquivo restaurado.
- O volume `logos_stage_media` (imagens públicas) segue o mesmo procedimento, com outro nome de arquivo.
- **Limitação verificada.** As imagens da biblioteca de mídia são servidas publicamente pelo nginx em `/media/`. A API oculta as reproduções com direitos pendentes ou restritos, mas o arquivo continua acessível a quem souber a URL (o nome é aleatório, porém não é segredo). Portanto, reproduções com direitos pendentes ou restritos **não devem ser enviadas à biblioteca de mídia** até a autorização. A ocultação no frontend não é tratada como proteção.

## 8. Etapa F — Pesquisa avançada integrada (migration 0017)

- `0017_search_index`: aditiva. Cria `SearchDocument` (índice derivado, um registro por tipo e registro original, com a restrição única `unique_search_document`), `SearchIndexRun` (histórico de verificações e reconstruções, sem consultas dos visitantes) e 3 índices B-tree. Também executa `RunPython` exclusivo do PostgreSQL:
  - `CREATE EXTENSION IF NOT EXISTS pg_trgm`;
  - 7 índices GIN `gin_trgm_ops` (`articles_search_<campo>_trgm`).
- A reversão remove **somente** os índices e as tabelas. A extensão `pg_trgm` é compartilhada e **nunca** é removida.
- Novas dependências:
  - `pypdf==7.2.0` (inspeção estrutural dos PDFs). A imagem do backend precisa ser reconstruída.
  - `django.contrib.postgres` em `INSTALLED_APPS`.
  - Escopo de limitação `search` (`SEARCH_RATE`, padrão `120/min`).
- Pré-requisito no destino: o usuário do banco precisa poder criar a extensão (dono do banco no PostgreSQL 13+, por ser extensão confiável) ou a extensão já deve existir. Não elevar privilégios: se faltar permissão, um administrador cria a extensão antes.
- Depois do `migrate`:
  1. `python manage.py search_index` (reconstrução idempotente);
  2. `python manage.py search_index --check` (deve relatar 0 problemas).
  A partir daí, o índice é mantido por sinais na mesma transação de cada alteração.
- Na promoção a outro ambiente, seguir a seção 4. O passo 2 deve listar a 0017 (e as anteriores ainda não aplicadas).
- Backup validado antes da 0017 (ensaio 8089):
  - banco: `_baseline/stage_backups/stage-db-20261204-2144-pre-0017-pesquisa.dump`, com 67 TABLE DATA no `pg_restore --list` e SHA-256 `540487183f4b8eb9b8f77785f0e6982cf8db15fe0aad60d1672bb8b502cdf34e` (arquivo `.sha256` ao lado);
  - volume privado: `stage-documents-20261204-2144-pre-0017.tar.gz`, SHA-256 `12b628e881d5a180eccf6e3eb8f316d34ba3a382af0ec941981a0602399f0f49` (volume ainda sem PDFs);
  - imagens marcadas: `logos-historia-{backend,frontend}:stage-20261204-2144-pre-0017`.
- Plano inspecionado (`migrate --plan`): somente `articles.0017_search_index` (2 `CreateModel` + `RunPython`). Aplicada no ensaio 8089. A extensão `pg_trgm` 1.6 foi criada no banco exclusivo do ensaio pelo próprio usuário do ensaio, sem alterar privilégios.
- Índice inicial: 50 registros públicos (44 artigos, 2 temas, 2 categorias, 2 livros). `search_index --check`: 0 inconsistências.
- Apply, reversão para a 0016 (a extensão é mantida) e reaplicação foram testadas antes em PostgreSQL 16 descartável.
