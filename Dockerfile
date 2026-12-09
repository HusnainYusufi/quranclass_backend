# syntax=docker/dockerfile:1.7
#
# Quran Class API images (docs/ops/deployment.md).
#
#   docker build --target runtime -t quranclass-api .       API and worker
#   docker build --target migrate -t quranclass-migrate .   prisma migrate deploy
#
# One runtime image runs both processes:
#   API:    node --import ./dist/instrument.js dist/main.js     (default CMD, RUN_JOBS=false)
#   worker: node --import ./dist/instrument.js dist/worker.js
# The migrate image carries the Prisma CLI and runs before a new API starts.

ARG NODE_VERSION=26
ARG PNPM_VERSION=12.14.0

FROM node:${NODE_VERSION}-slim AS base
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
# Node 25+ no longer ships Corepack, so pnpm is installed from npm. OpenSSL is
# needed by the Prisma schema engine (migrations).
RUN npm install -g "pnpm@${PNPM_VERSION}" && npm cache clean --force \
 && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# All dependencies, with the Prisma client generated (postinstall). Loading
# prisma.config.ts needs a DATABASE_URL; nothing connects to it here.
FROM base AS deps
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY prisma ./prisma
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm config set store-dir /pnpm/store && pnpm install --frozen-lockfile

FROM deps AS build
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN pnpm build

# Production dependencies only. No install scripts: the Prisma client is
# already compiled into dist/generated.
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm config set store-dir /pnpm/store \
 && pnpm install --frozen-lockfile --prod --ignore-scripts

FROM deps AS migrate
USER node
CMD ["pnpm", "prisma", "migrate", "deploy"]

FROM node:${NODE_VERSION}-slim AS runtime
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION} \
    PORT=4000
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 4000
# tini forwards SIGTERM so Nest shutdown hooks drain requests and jobs.
ENTRYPOINT ["/usr/bin/tini", "--"]
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--import", "./dist/instrument.js", "dist/main.js"]
