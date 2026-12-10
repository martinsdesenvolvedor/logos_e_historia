# Home — pré-visualização do modelo (somente ensaio)

- Ativada só no build do ensaio: `docker-compose.stage.yml` passa `VITE_HOME_DEMO=1`; o `frontend/Dockerfile` tem `ARG VITE_HOME_DEMO=0` (padrão desligado).
- Sem a flag, o pacote não contém `src/demo/` (dados e 38 imagens demonstrativas) nem o selo "Modelo · demonstração" (verificado no build).
- Acesso: administrador autenticado + `/?visualizacao=modelo`. Nada é gravado no banco.
- Imagens do esboço: `src/demo/img/` (demonstração) e `src/assets/home/` (atalhos "Explore a biblioteca", usados na Home real).
- Na promoção ao operacional: NÃO passar `VITE_HOME_DEMO=1`. Decidir se as duas imagens de atalho seguem para produção.
- Cópias anteriores: Dockerfile.frontend.antes-homemodelo, docker-compose.stage.antes-homemodelo.yml.
