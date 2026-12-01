FROM python:3.12-alpine

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# apk upgrade: traz as correções de segurança publicadas depois da imagem base.
RUN apk upgrade --no-cache \
    && apk add --no-cache --virtual .build-deps \
        build-base \
        python3-dev \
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
        libffi \
        openssl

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

COPY . .

EXPOSE 8000

CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000"]