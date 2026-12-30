#!/usr/bin/env bash
# Sobe a imagem do backend sem escolher settings (ela já vem com os de produção) e valida o essencial
# sem banco: imports de todas as rotas, system checks de deploy, logging JSON e,
# com um Redis descartável, cache e tarefas do Celery de ponta a ponta.
# Segredos são gerados na hora; nada aqui é usado em produção.
set -euo pipefail

IMAGE="${1:?uso: smoke_production_image.sh <imagem>}"
ENV_FILE="$(mktemp)"
OUTPUT="$(mktemp)"
REDIS="elo-smoke-redis-$$"
WORKER="elo-smoke-worker-$$"
cleanup() {
  docker rm -f "$WORKER" "$REDIS" >/dev/null 2>&1 || true
  rm -f "$ENV_FILE" "$OUTPUT"
}
trap cleanup EXIT

secret() { openssl rand -hex 32; }

cat > "$ENV_FILE" <<ENV
SECRET_KEY=$(secret)
JWT_SECRET=$(secret)
FIELD_ENCRYPTION_KEY=$(secret)
ASAAS_WEBHOOK_TOKEN=$(secret)
ASAAS_API_KEY=$(secret)
ASAAS_BASE_URL=https://api.asaas.com/v3
BFF_PROXY_SECRET=$(secret)
ALLOWED_HOSTS=api.example.test
CORS_ALLOWED_ORIGINS=https://app.example.test
CSRF_TRUSTED_ORIGINS=https://app.example.test
DATABASE_URL=postgres://smoke:smoke@127.0.0.1:5432/smoke
REDIS_URL=redis://127.0.0.1:6379/0
PRIVATE_MEDIA_STORAGE_REQUIRED=False
CLINICAL_UPLOAD_SCANNER_BACKEND=clamd
CLAMAV_HOST=clamav.example.test
ENV

run() { docker run --rm --network none --env-file "$ENV_FILE" "$IMAGE" "$@"; }

echo "==> manage.py check --deploy (carrega settings, apps e todas as URLs)"
run python manage.py check --deploy --fail-level ERROR

echo "==> Renderização de PDF disponível (WeasyPrint com Pango)"
run python -c "import weasyprint; weasyprint.HTML(string='<p>ok</p>').write_pdf()"

echo "==> Montagem do PDF assinado disponível (pypdf)"
run python -c "from pypdf import PdfWriter; PdfWriter()"

echo "==> Logging JSON de produção"
run python -c "
import logging
import django
django.setup()
logging.getLogger('apps').warning('smoke-log')
" >"$OUTPUT" 2>&1 || { cat "$OUTPUT"; exit 1; }
if grep -q "Logging error" "$OUTPUT" || ! grep -q '"event": "smoke-log"' "$OUTPUT"; then
  echo "Logging de produção não gerou JSON válido:" >&2
  cat "$OUTPUT" >&2
  exit 1
fi

echo "==> Cache e Celery com Redis real (as versões de celery, kombu e redis precisam combinar)"
# Sem rede externa: a aplicação entra na rede do contêiner do Redis (127.0.0.1).
docker run -d --name "$REDIS" --network none redis:7-alpine >/dev/null
docker run -d --name "$WORKER" --network "container:$REDIS" --env-file "$ENV_FILE" "$IMAGE" \
  celery -A config worker --loglevel=INFO --concurrency=1 \
  --queues=default,exports,uploads,communications >/dev/null
if ! timeout 90 docker run --rm -i --network "container:$REDIS" --env-file "$ENV_FILE" "$IMAGE" python - <<'PY'
import django

django.setup()

import celery
import kombu
import redis
from django.core.cache import cache

from apps.core.health.checks import check_redis
from config.celery import app

print(f"celery {celery.__version__}, kombu {kombu.__version__}, redis {redis.__version__}")

assert check_redis(), "readiness do Redis falhou"
cache.set("smoke", 1, timeout=30)
assert cache.incr("smoke") == 2, "cache não incrementou"

# celery.accumulate é uma tarefa embutida que devolve os argumentos: exercita
# envio, consumo e resultado sem tocar no banco. O countdown cobre as agendadas.
for queue in ("default", "exports", "uploads", "communications"):
    for countdown in (None, 1):
        result = app.send_task(
            "celery.accumulate", args=[queue], queue=queue, countdown=countdown
        )
        assert result.get(timeout=30) == [queue], f"resposta inesperada em {queue}"
    print(f"fila {queue}: ok")
PY
then
  echo "Celery ou cache falhou com o Redis. Log do worker:" >&2
  docker logs "$WORKER" >&2
  exit 1
fi

echo "Imagem de produção OK."
