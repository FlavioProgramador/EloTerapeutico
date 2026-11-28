#!/usr/bin/env bash
# Sobe a imagem do backend com config.settings.production e valida o essencial
# sem banco nem Redis: imports de todas as rotas, system checks de deploy e
# logging JSON. Segredos são gerados na hora; nada aqui é usado em produção.
set -euo pipefail

IMAGE="${1:?uso: smoke_production_image.sh <imagem>}"
ENV_FILE="$(mktemp)"
OUTPUT="$(mktemp)"
trap 'rm -f "$ENV_FILE" "$OUTPUT"' EXIT

secret() { openssl rand -hex 32; }

cat > "$ENV_FILE" <<ENV
DJANGO_SETTINGS_MODULE=config.settings.production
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

echo "Imagem de produção OK."
