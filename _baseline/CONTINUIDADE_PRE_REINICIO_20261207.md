# Lógos & História — continuidade antes do reinício do Windows (07/12/2026)

Sem credenciais, tokens ou senhas neste arquivo. Projeto: C:\projetos\logos_fase2. Entrega só no ensaio 8089 (banco logos_stage); operacional 8088 (logos_historia_v2) intocado.

## Estado
- 8088 e 8089 respondiam HTTP 200 na última checagem (07/12 ~06:15). Motor do Docker Desktop travado: `docker ps/version/cp` pendurados (processos do Docker com início em 28/11; pipe docker_engine existe mas não responde).
- Homologação manual SUSPENSA no Teste 10 — Rejeição de comentários (bloqueada pelo "Token inválido").
- Implementação estrutural das sessões independentes NÃO COMEÇOU (Docker travado). Nenhuma migration nova criada/aplicada nesta etapa.

## Concluído no 8089 (código em disco e imagem `logos-historia-frontend:next` / `logos-historia-backend:next`)
- Cabeçalhos/breadcrumbs padronizados, Contato/Entrar/Cadastro, faixa Últimos|Mais lidos com datas, coluna de leitura reordenada, sumário sem sticky, formulário de comentários.
- Autor dos comentários: `public_name()` em backend/articles/serializers.py (nome → login sem "@" → "Leitor"); serializer admin usa o mesmo; iniciais no frontend (ArticlePage.jsx). Comentário 84 pertence à conta admin (id 1, sem nome cadastrado).
- Redirecionamento pós-login: frontend/src/lib/returnTo.js (safeReturn anti open redirect), LoginPage com redirecionamento único, retorno a #comments-title; teste tests/returnTo.test.mjs. 39/39 testes de frontend.
- Token inválido (frontend): api.js emite evento `logos:session-lost` em 401 com token enviado (fora de /auth/, só se o token local é o mesmo); AuthContext zera o usuário; ArticlePage guarda rascunho (sessionStorage `logos-comment-draft:<slug>:<id>`) e mostra mensagem; sem reenvio.
- Arquivo de teste backend/articles/test_sessions_audit.py (3 testes: mesma conta compartilha token; logout derruba a outra; contas diferentes independentes). Resultado NÃO obtido (docker travou); a cópia para o contêiner (docker cp) também não concluiu. Repetir somente este teste.

## Diagnóstico de autenticação (comprovado)
DRF `Token` único por usuário. Login = get_or_create (reutiliza); logout apaga o token → derruba todas as outras sessões. Log: POST /auth/logout/ 05:31:35 (admin); novo token admin criado 05:41:41. Janela normal ficou com token morto e UI autenticada. Painel admin usa AdminSession (separado; não alterar).
TokenAuthentication usada em: REST_FRAMEWORK (settings.py), admin_api/views.py (linhas ~64 e ~112). Token criado em views.py (RegisterActivate ~59, LoginView ~87), apagado em LogoutView (~95).

## Autorizado pelo usuário (exclusivamente ensaio 8089/logos_stage)
Migration aditiva para sessões independentes: avaliar UserSession vs Knox vs sessões Django; token só como hash; criação/último uso/expiração (inatividade + absoluta, configuráveis)/revogação/dispositivo; logout revoga só a própria sessão; preparar "sair de todos" (sem UI); eventos de segurança (senha, desativação etc.); transição controlada dos tokens legados com prazo, sem emitir novos legados, sem apagar tabelas; admin intocado; testes reais (duas sessões, logout, revogação, expiração, senha, conta desativada, rascunhos, redirecionamento, salvos, cadastro, isolamento admin, sem vazamento de token); atualizar test_sessions_audit; relatório final.
Pré-requisitos: backup validado do logos_stage antes; inspecionar migration; testar em banco isolado.

## Backups e imagens
- Dumps do stage em _baseline/stage_backups/ (último listado acima; o mais recente é de 04/12, ANTES das mudanças de hoje; nenhum backup novo feito hoje).
- Imagens de retorno (criadas por `docker tag`): logos-historia-frontend:stage-20261207-pre-autor, -pre-retorno, -pre-sessao; logos-historia-backend:stage-20261207-pre-autor; anteriores stage-20261206-* (pre-sticky, pre-leitura, etc.). Não verificadas após o travamento.

## Ponto de retomada
1. `docker ps` responde? Contêineres logos_stage_* saudáveis; 8088/8089 = 200; HORVIUM só leitura.
2. Rodar só `articles.test_sessions_audit` (docker cp do arquivo + manage.py test, em background, sem stdin).
3. Backup validado do logos_stage (pg_dump -Fc em _baseline/stage_backups/, pg_restore --list para validar).
4. Implementar sessões independentes conforme o roteiro autorizado; migration aditiva; build `docker compose -p logos-historia-stage -f docker-compose.stage.yml --env-file .env.stage build backend frontend` + `up -d --no-deps` (tag de retorno antes).
5. Testes reais, depois relatório e aguardar homologação (retomar Teste 10).
Regras: pt-BR; sem Git/commits/deploys; não mexer em 8088/HORVIUM; economizar tokens; Django `manage.py test` pode pedir confirmação no stdin se sobrar banco test_ (usar --noinput).

---
## ATUALIZAÇÃO 07/12/2026 (após o reinício): sessões independentes IMPLEMENTADAS no 8089 — aguardando homologação manual

- Modelo `UserSession` (backend/articles/user_sessions.py), migration `0018_user_session` aplicada SOMENTE no logos_stage. Operacional 8088 sem alteração.
- Credencial em cookie HttpOnly/Secure/SameSite=Lax (path /api/), só o hash no banco; CSRF do Django nas alterações. Inatividade 14 dias, máximo 60 dias (USER_SESSION_IDLE_SECONDS / USER_SESSION_MAX_AGE_SECONDS). Nome do cookie no ensaio: logos_stage_session.
- Token DRF antigo não é mais aceito nem emitido (tabela preservada). Quem estava logado entra de novo uma vez.
- Logout revoga só a sessão (e a autorização do painel) daquele navegador.
- Testes: backend 242 (suíte completa) e frontend 39; script `_tools/run_tests_stage.sh`. test_sessions_audit.py reescrito para a nova política.
- Backups: _baseline/stage_backups/stage-db-20261207-0724-pre-0018-sessoes.dump (restauração testada) e stage-db-20261207-0747-antes-aplicar-0018.dump.
- Retorno: imagens `stage-20261207-pre-sessoes` (backend e frontend); a tabela nova pode ficar no banco.
- Contêineres do ensaio têm restart=no: após reiniciar o Windows, `docker start logos_stage_db logos_stage_backend logos_stage_frontend`.
- Retomar: homologação manual no Teste 10 (rejeição de comentários) + teste com janela normal e anônima.
- Promoção futura ao operacional: exige autorização; domínio final precisa de HTTPS (cookie Secure).

## 07/12/2026 — Google Analytics 4 e consentimento (no ensaio 8089, aguardando homologação)
- Código: frontend/src/lib/{analyticsRules,consent,analytics}.js, components/{AnalyticsTracker,CookieConsent}.jsx; testes tests/analytics*.test.mjs (50/50 no frontend).
- Ensaio: VITE_ANALYTICS_ENABLED=false e VITE_ANALYTICS_SIMULATE=true (eventos só em window.__logosAnalytics e no console).
- Rollback: imagem logos-historia-frontend:stage-20261207-pre-analytics. Sem migrations; backend e 8088 não alterados.
- Antes de ativar em produção: desligar no Google a medição otimizada (histórico, pesquisa, formulários, cliques de saída, vídeo) e a coleta de dados fornecidos pelo usuário (e-mail/telefone/endereço); validar no Tag Assistant; build com os 4 VITE_* como build args.

## 08/12/2026 — Google Analytics 4 HOMOLOGADO (ensaio 8089) — não repetir os testes
Oito testes manuais aprovados pelo proprietário: banner, rejeição, aceite e persistência, personalização e revogação,
navegação SPA sem duplicações, artigos salvos, exclusão das áreas privadas, interrupção imediata da coleta simulada.
Configurações no Google concluídas pelo proprietário: medição otimizada ajustada (histórico, rolagem, cliques de saída,
pesquisa, formulários, vídeos e downloads desligados); dados fornecidos pelo usuário desligados na tag e na propriedade;
Google Signals desligado; personalização de anúncios desligada nas 307 regiões; retenção de 2 meses sem renovação por
atividade; dimensões article_slug, article_category, article_theme, method e link_type cadastradas.
A coleta real continua DESATIVADA.

Pendência registrada (não executar sem pedido): hospedar localmente as fontes do Google Fonts.

## 08/12/2026 — reCAPTCHA v3 no formulário de Contato (aguardando homologação)
- SiteVerify (legacy secret key da própria chave; sem credencial nova nem faturamento). Código: backend/articles/recaptcha.py,
  frontend/src/lib/recaptcha.js; testes backend/articles/test_recaptcha.py e frontend/tests/recaptcha.test.mjs.
- Desligado no ensaio. Para o teste real (em http://localhost:8089), o proprietário preenche no .env.stage:
  RECAPTCHA_SECRET_KEY, RECAPTCHA_ENABLED=true, VITE_RECAPTCHA_ENABLED=true; depois build do frontend e `up -d` de backend e frontend.
- Rollback: imagens stage-20261208-pre-recaptcha (backend e frontend). Sem migrations; 8088 não alterado.
- Contato continua apenas gravando a mensagem no painel: não há envio de e-mail (SES fora do escopo).
- 08/12/2026: reCAPTCHA ATIVADO só no ensaio 8089 (chave no .env.stage, inserida pelo proprietário); homologação manual pendente
  em http://localhost:8089/contato. Imagem do frontend anterior à ativação: stage-20261208-recaptcha-desligado.

## 08/12/2026 — Editor editorial e acadêmico (publicado no ensaio 8089; aguarda homologação manual do proprietário)
- Rollback: imagens `logos-historia-backend|frontend:stage-20261208-pre-editor-completo`; fontes anteriores em `_baseline/pre-editor-20261208/`; backup `_baseline/stage_backups/logos_stage_20261208_pre_editor.dump`.
- Testes: backend 274 OK, frontend 59 OK, navegador em ambiente descartável. Nenhuma migration aplicada.
- Pendente de autorização: `_baseline/PROPOSTA_REFERENCIAS_ACADEMICAS.md` (migration 0019).
- Rascunho usado na homologação: artigo 57 (`teste-homologacao-editorial`).

## 09/12/2026 — Segundo pacote de refinamento editorial e funcional (publicado no ensaio 8089; aguarda homologação manual)
- Rollback: imagens `logos-historia-backend|frontend:stage-20261209-pre-pacote2`; fontes em `_baseline/pre-pacote2-20261209/`; backup `_baseline/stage_backups/logos_stage_20261209_pre_pacote2.dump`.
  Voltar: `docker tag <imagem>:stage-20261209-pre-pacote2 <imagem>:next` (backend e frontend) e `docker compose -p logos-historia-stage -f docker-compose.stage.yml --env-file .env.stage up -d --no-deps backend frontend`.
- Sem migrations (continua em 0018_user_session; `makemigrations --check` limpo). Testes: backend 279 OK, frontend 70 OK; navegador em ambiente descartável.
- Itens: Destaque/Explicação com cabeçalho por CSS (sem alterar HTML salvo); legenda/fonte da imagem; formulário de referência compartilhado; prevenção de referências duplicadas (409 + aviso + trava no backend);
  citação curta corrigida (triplo clique); prévia da URL; SEO automático com prévia; redirecionamento após publicar; "Ver artigo publicado"; sidebar direcional (≥1024px); largura editorial 680px (desktop); anúncios no texto (reuso da infraestrutura); sessão do painel entre abas (BroadcastChannel).
- Referências 1 e 2 (Agostinho, Confissões) são duplicatas reais (criadas com 8 ms de diferença); NÃO unificadas. Artigo 57 cita as duas. Unificação só com autorização.
- Pendente de autorização: migration 0019 (`PROPOSTA_REFERENCIAS_ACADEMICAS.md`) e eventual restrição de unicidade no banco (somente proposta).
- Homologação manual: Teste 15 (editar artigo publicado) e despublicação continuam pendentes. 8088 preservado.

## 09/12/2026 — Sistema de publicidade, campanhas e rodízio (publicado no ensaio 8089; aguarda homologação manual do proprietário)
- Migration aplicada SOMENTE no `logos_stage`: `articles.0019_publicidade_campanhas` (aditiva: Advertiser, AdCampaign, AdCreative, AdSettings, AdMetricDaily). `makemigrations --check` limpo. A migration acadêmica continua NÃO autorizada/aplicada e deverá ser gerada como 0020 dependendo da 0019 (nota em `PROPOSTA_REFERENCIAS_ACADEMICAS.md`).
- Posições article-07…article-12 criadas INATIVAS (comando `setup_inline_ads`, idempotente). Estado após a publicação: 57 artigos, 67 posições (61+6), 36 mídias, 2 referências; 0 anunciantes/campanhas/peças/métricas (nenhuma campanha fictícia no banco do ensaio).
- Testes: backend 312 OK (inclui 36 de publicidade); frontend 78 OK; navegador em ambiente descartável (1.390 palavras → 3 anúncios em computador/tablet/celular; artigo longo → 9/8/6; artigo curto → 0; pré-visualização administrativa não conta; pausa/reativação; simulador com valores não salvos; métricas reais aparecem na Visão geral).
- Painel: /painel-admin/publicidade com abas Visão geral, Campanhas (anunciantes, campanhas, peças), Posições, Distribuição e rodízio (equilibrado, por peso, prioridade+peso com 85% configurável), Configurações (por dispositivo + simulador).
- Faixas responsivas: celular ≤600 px, tablet 601–1100 px, computador >1100 px.
- ROLLBACK de código: `docker tag logos-historia-backend:stage-20261209-pre-publicidade logos-historia-backend:next` (idem frontend) e `docker compose -p logos-historia-stage -f docker-compose.stage.yml --env-file .env.stage up -d --no-deps backend frontend`. As imagens antigas funcionam com as tabelas novas (ignoradas).
- ROLLBACK de dados: dumps `_baseline/stage_backups/logos_stage_20261209_pre_publicidade.dump` e `..._pre_migration_0019.dump` (idênticos; restore validado em banco descartável). Fontes anteriores em `_baseline/pre-publicidade-20261209/`.
- Reversão da migration (`migrate articles 0018`) APAGA as tabelas de publicidade: NÃO executar automaticamente; se já houver campanhas/métricas, preservar os dados e pedir autorização antes.
- Pendente: homologação manual do proprietário (cadastro das primeiras campanhas reais por ele), além das pendências anteriores (Teste 15 da sessão administrativa). 8088 preservado (HTTP 200, intocado).

## 09/12/2026 — Pacote consolidado de melhorias da publicidade (30 itens; publicado no ensaio 8089; aguarda homologação manual)
- Migration aplicada SOMENTE no `logos_stage`: `articles.0020_publicidade_composicao_cta_efeitos` (aditiva: composição por posição, efeitos e CTA por peça, campos de animação na mídia). Validada antes em cópia do dump (banco temporário, já removido). `makemigrations --check` e `manage.py check` limpos. Nenhuma outra migration pendente.
- Backup: `_baseline/stage_backups/stage_pre_0020_composicao_20261209-1350.dump` (+ `.sha256`; `pg_restore --list` com 764 entradas). Imagens de rollback: `logos-historia-{backend,frontend}:stage-20261209-pre-composicao`.
- ROLLBACK de código: `docker tag logos-historia-backend:stage-20261209-pre-composicao logos-historia-backend:next` (idem frontend) e `docker compose -p logos-historia-stage -f docker-compose.stage.yml --env-file .env.stage up -d --no-deps backend frontend`. As colunas novas são aditivas: o código anterior continua funcionando sem reverter a migration (reverter 0020 só remove colunas novas; ainda assim, só com autorização).
- Estado após a publicação: 57 artigos, 67 posições, 36 mídias, 0 anunciantes/campanhas/peças/métricas; article-07…12 inativas; nenhuma composição configurada (padrão = anúncio único em todas as posições). 8088 intocado (HTTP 200).
- Testes: backend 348 (suíte completa; 1 expectativa antiga ajustada em test_home: altura de celular 120 → 100 numa faixa 970×90, regra nova do item 20) + novos em `test_ads_composition.py`; frontend 102 OK; navegador em ambiente descartável nas larguras 320, 390, 600, 601, 768, 1024, 1100, 1101, 1440 e 1920 px (sem rolagem horizontal; composição só pela largura do contêiner; sem compressão).
- Defeitos achados e corrigidos na validação em navegador: `.prose a` sobrepondo cor/sublinhado do botão (CTA); rodapé de modal herdando o estilo escuro do `<footer>` do site; prévia de composição quebrando com `allowed` ausente.
- Pendente: homologação manual do proprietário; validação da IMPRESSÃO real dos artigos (apenas regras CSS verificadas); Teste 15 da sessão administrativa; migration acadêmica 0019 (proposta) continua NÃO autorizada.

## 2026-12-10 — Publicidade, melhorias 31 e 32 (publicadas no ensaio) e preparação para o Git

- 31: nome, responsável, e-mail e telefone obrigatórios (painel e API). Cadastro antigo incompleto só aceita ativar/desativar até ser completado. 32: paginação no servidor (10; 25/50), pesquisa e filtros em anunciantes e campanhas; campanhas passaram a ordenar por nome.
- Publicado no 8089 sem migration. Backup `stage_backups/stage_pre_publicacao_31_32_20261210-1003.dump`; rollback pelas imagens `logos-historia-{backend,frontend}:stage-20261210-pre-31-32` (retag para `:next` e `up -d --no-deps backend frontend`). 76 tabelas idênticas antes e depois.
- Git: `.git` criado pelo proprietário (sem commits, índice ou remoto). `.gitignore`, `.gitattributes`, `.env.example`, `.env.stage.example` prontos. NÃO fazer add/commit/push sem autorização expressa.
- Segurança (publicada no 8089 em 2026-12-10, só o backend; rollback `logos-historia-backend:stage-20261210-pre-seguranca`): `DEBUG` desligado por padrão; `config/secret_key.py` exige chave de 32+ caracteres fora de `DJANGO_DEBUG=True`; Dockerfile passa chave descartável ao `collectstatic`; desenvolvimento local usa `start_server.ps1`.
- Testes: backend 366, frontend 106.
- Pendente: homologação de 31/32 pelo proprietário; autorização do primeiro commit.
