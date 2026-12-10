# Promoção do painel administrativo — procedimento e rollback

Estado: ensaiado integralmente no ambiente isolado (porta 8089). Nada foi aplicado ao ambiente operacional (8088) nem ao banco `logos_historia_v2`.
Execução somente com autorização específica do proprietário.

## 0. Pré-condições
- Homologação manual do ensaio (8089) aprovada.
- Nenhuma edição em andamento no painel público/Django Admin (a promoção tem uma janela curta de indisponibilidade).
- Variáveis opcionais no `.env` operacional (padrões já seguros): `ADMIN_SESSION_MAX_AGE_SECONDS=28800`, `ADMIN_SESSION_IDLE_SECONDS=1800`, `LOGIN_MAX_FAILURES=5`, `LOGIN_FAILURE_WINDOW_SECONDS=900`.
- O nginx operacional deve continuar sobrescrevendo `X-Real-IP` (já faz: `proxy_set_header X-Real-IP $remote_addr`) e a porta do backend não pode ser publicada.

## 1. Backup (criptografado, antes de qualquer alteração)
1. `pg_dump -Fc` de `logos_historia_v2` direto para `openssl enc -aes-256-cbc -pbkdf2` (sem arquivo em claro).
2. `tar` do volume `logos_media` (montado somente leitura) direto para `openssl enc`.
3. `sha256sum` dos arquivos; restaurar em banco/volume do ensaio e comparar `_baseline/editorial_checksums_v2.sql` (13 verificações) com o operacional.
4. Etiquetar as imagens atuais: `docker tag logos-historia-backend:local logos-historia-backend:previous` (idem frontend).

## 2. Promoção
1. `docker compose build backend frontend` (a partir do código validado).
2. `docker compose stop frontend backend` (o banco permanece ligado).
3. `docker compose --profile tools run --rm migrate` → aplica `0007_admin_cms_foundation` (apenas aditiva: 4 tabelas novas, colunas de capa em artigos/temas, permissão `publish_article`).
4. `docker compose up -d backend frontend`.
5. `docker compose run --rm backend python manage.py setup_admin_groups` (idempotente e aditivo; não altera usuários).
6. Verificações: checksums v2 idênticos ao pré-promoção; `/api/articles/`, `/admin/login/`, `/painel-admin`; login de um superusuário; `check` e `makemigrations --check`.
7. Atribuir grupos aos usuários da equipe pelo painel (Usuários → Acesso) — somente superusuário.

## 3. Alterações esperadas × preservadas
- Esperadas: tabelas `articles_mediaasset`, `articles_articlerevision`, `articles_adminsession`, `articles_loginattempt`; colunas `cover_asset_id`, `cover_credit` (artigos) e `cover_asset_id`, `cover_alt`, `cover_credit` (temas); permissões novas (modelos novos + `publish_article`); grupos Editor, Publicador e Moderador.
- Preservadas (hash idêntico): categorias, temas, artigos (IDs, slugs, títulos, conteúdos, datas, números), visualizações, comentários, contatos, newsletter, usuários, tokens, histórico, vínculos usuário↔grupo e usuário↔permissão.
- Conteúdo existente só é sanitizado quando o artigo for salvo; a API pública já o sanitiza na leitura sem alterar o banco.

## 4. Rollback (nunca automático; nunca destrutivo sem exportação)
Cenário A — falha antes do `migrate`: nada mudou. `docker compose up -d` com as imagens `:previous` (retag para `:local`).
Cenário B — falha depois do `migrate`, ainda sem uso do painel (tabelas novas vazias):
1. Parar backend/frontend. 2. Conferir contagens das tabelas novas (devem ser 0). 3. `migrate articles 0006`. 4. Retag `:previous` → `:local` e `up -d`.
Cenário C — painel já usado (há imagens, versões, artigos revisados ou registros administrativos):
1. NÃO executar `migrate articles 0006` (apagaria as tabelas novas e as capas).
2. Exportar as tabelas novas e as colunas novas para arquivo criptografado (`COPY ... TO STDOUT | openssl enc`): `articles_mediaasset`, `articles_articlerevision`, `articles_adminsession`, `articles_loginattempt`, `cover_*` de artigos e temas, e o volume `logos_media`.
3. Preferir restaurar o dump pré-promoção em um banco NOVO (`pg_restore` em `logos_historia_v2_rb`) e apontar `POSTGRES_DB` para ele, mantendo `logos_historia_v2` intacto para análise; reaplicar manualmente o que for necessário.
4. Subir as imagens `:previous`.
Em todos os casos: nenhum banco, volume ou backup é apagado sem autorização específica.

## 5. Ambiente de ensaio (8089)
Volumes exclusivos `logos_stage_pgdata` e `logos_stage_media`; contêineres `logos_stage_*`; rede `logos_stage_net`. Permanecem até autorização para remoção.
