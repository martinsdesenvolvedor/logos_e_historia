#!/bin/sh
# Roda os testes do backend num contêiner descartável com uma cópia do código (não toca nos volumes de mídia do ensaio).
# Uso (Git Bash, na raiz): MSYS_NO_PATHCONV=1 sh _tools/run_tests_stage.sh [módulos...]
# raiz do projeto a partir do próprio script (pwd -W devolve C:/... no Git Bash)
cd "$(dirname "$0")/.." || exit 1
ROOT=$(pwd -W 2>/dev/null || pwd)
exec docker compose -p logos-historia-stage -f docker-compose.stage.yml --env-file .env.stage run --rm --no-deps -T -e RECAPTCHA_ENABLED=false -e RECAPTCHA_SECRET_KEY= \
  -v "$ROOT/backend:/src:ro" backend sh -c 'mkdir -p /tmp/w && cd /src && tar cf - --exclude=./.venv --exclude=./.local --exclude=./media --exclude=./private_documents --exclude=./db.sqlite3 . | (cd /tmp/w && tar xf -) && cd /tmp/w && python manage.py collectstatic --noinput >/dev/null && DOCUMENT_FILES_ROOT=/tmp/w/private_documents python manage.py test "$@" --noinput' sh "$@" </dev/null
