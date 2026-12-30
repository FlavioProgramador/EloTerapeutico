# syntax=docker/dockerfile:1

# Dependências completas: usadas no build e no ambiente de desenvolvimento.
FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
COPY scripts ./scripts
RUN npm ci --silent

# Desenvolvimento (docker-compose): código montado por volume e `npm run dev`.
# Fica como root: os volumes anônimos de node_modules e .next do compose são
# criados pelo Docker com dono root. Só a imagem de produção troca de usuário.
FROM deps AS development
ENV NODE_ENV=development
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev"]

# Build de produção.
FROM deps AS build
COPY . .
ARG LIVEKIT_URL=""
ENV LIVEKIT_URL=${LIVEKIT_URL}
RUN npm run build

# Imagem final: só dependências de produção, sem código-fonte nem ferramentas
# de desenvolvimento, rodando como o usuário sem privilégios `node`.
FROM node:26-alpine AS production
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json* ./
# Depois de instalar, tira npm/npx/corepack da imagem: não são usados em runtime
# e são a maior fonte de alertas da varredura de vulnerabilidades.
RUN npm ci --omit=dev --ignore-scripts --silent && npm cache clean --force \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
        /usr/local/lib/node_modules/corepack /usr/local/bin/corepack
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build /app/next.config.ts ./next.config.ts
ARG LIVEKIT_URL=""
ENV LIVEKIT_URL=${LIVEKIT_URL}
# Data das correções do Alpine, informada pela CI. Parece sem uso, mas é o que
# renova a camada abaixo: sem mudar o valor, o cache de build devolve o
# `apk upgrade` antigo e a imagem sai sem as correções mais recentes.
ARG ALPINE_PATCH_DATE=""
# apk upgrade: traz as correções de segurança publicadas depois da imagem base.
# Fica no fim para a renovação não refazer o `npm ci` acima.
RUN apk upgrade --no-cache
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start"]
