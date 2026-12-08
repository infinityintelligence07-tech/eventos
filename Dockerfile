# syntax=docker/dockerfile:1
# Duas imagens no mesmo arquivo (EasyPanel: um serviço para cada target; sem --target, sai a web):
#   docker build --target web    -t eventos-web .
#   docker build --target worker -t eventos-worker .

FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci

FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Impressão digital do código (antes do build, que não mexe em src/): vai para a imagem final como /app/.versao.
RUN sh scripts/impressao-do-codigo.sh > .versao
# O next.config.ts lê EVENTOS_URL_PUBLICA no build (origens das server actions). O EasyPanel passa as variáveis
# do serviço como build args; sem este ARG ela não chega ao build e as actions recusam o domínio público.
ARG EVENTOS_URL_PUBLICA
ENV EVENTOS_URL_PUBLICA=${EVENTOS_URL_PUBLICA}
RUN npm run build

# Worker (pg-boss): roda o TypeScript com tsx (dependência de produção), sem build.
FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS worker-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev

FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS worker
WORKDIR /app
ENV NODE_ENV=production
ENV EVENTOS_PROCESSO=worker
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 worker
COPY --from=worker-deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src
# Impressão digital do código, lida por src/core/versao.ts (o deploy confere pelo /api/versao).
COPY scripts/impressao-do-codigo.sh /tmp/impressao-do-codigo.sh
RUN sh /tmp/impressao-do-codigo.sh > .versao && rm /tmp/impressao-do-codigo.sh
USER worker
CMD ["node", "--import", "tsx", "src/worker.ts"]

# Web (último estágio: é o que sobe quando o build não passa --target, como no EasyPanel).
FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS web
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.versao ./.versao
USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
# Na porta em que o Next escuta: o EasyPanel injeta PORT (ex.: 80) e ela vence o ENV acima.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1
CMD ["node", "server.js"]
