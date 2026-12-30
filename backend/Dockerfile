FROM python:3.12-alpine

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# Data das correções do Alpine, informada pela CI. Parece sem uso, mas é o que
# renova a camada abaixo: sem mudar o valor, o cache de build devolve o
# `apk upgrade` antigo e a imagem sai sem as correções mais recentes.
ARG ALPINE_PATCH_DATE=""

# apk upgrade: traz as correções de segurança publicadas depois da imagem base.
RUN apk upgrade --no-cache \
    && apk add --no-cache --virtual .build-deps \
        build-base \
        libpq-dev \
        cairo-dev \
        gdk-pixbuf-dev \
        pango-dev \
        harfbuzz-dev \
        fribidi-dev \
        fontconfig-dev \
        libffi-dev \
        openssl-dev \
        cargo \
        rust \
    && apk add --no-cache \
        libpq \
        cairo \
        gdk-pixbuf \
        pango \
        harfbuzz \
        fribidi \
        fontconfig \
        font-dejavu \
        libffi \
        openssl

# Usuário sem privilégios para rodar a aplicação. UID 1000 por padrão para
# coincidir com o usuário comum do host quando o código é montado por volume
# no docker-compose de desenvolvimento.
ARG APP_UID=1000
ARG APP_GID=1000
RUN addgroup -S -g "${APP_GID}" app \
    && adduser -S -D -u "${APP_UID}" -G app -h /app -s /sbin/nologin app

WORKDIR /app

ARG REQUIREMENTS_FILE=requirements-prod.txt

COPY requirements*.txt ./

RUN python -m pip install --upgrade pip "setuptools>=78.1.1" \
    && python -m pip install -r ${REQUIREMENTS_FILE} \
    && apk del .build-deps \
    && rm -rf /usr/local/lib/python3.12/ensurepip/_bundled \
    # Produção não instala nada em runtime: sem o pip, sai junto o setuptools
    # antigo que ele carrega embutido (alerta da varredura). Dev mantém o pip.
    && if [ "${REQUIREMENTS_FILE}" = "requirements-prod.txt" ]; then python -m pip uninstall -y pip; fi

COPY --chown=app:app . .

# Pastas que a aplicação grava (collectstatic e mídia local de desenvolvimento).
RUN mkdir -p /app/staticfiles /app/media && chown -R app:app /app/staticfiles /app/media

# A imagem é de produção; o docker-compose de desenvolvimento troca este valor.
ENV DJANGO_SETTINGS_MODULE=config.settings.production

USER app

EXPOSE 8000

CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000"]