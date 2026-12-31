FROM node:22-alpine

WORKDIR /workspace

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0

RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* ./

COPY apps/backend/package.json apps/backend/package.json
COPY packages/shared-schemas/package.json packages/shared-schemas/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/eslint-config/package.json packages/eslint-config/package.json

RUN pnpm install --frozen-lockfile

COPY apps/backend apps/backend
COPY packages packages

RUN pnpm --filter @unyx-commerce/shared-schemas --filter @unyx-commerce/shared-types build

RUN pnpm --filter @unyx-commerce/backend prisma:generate

RUN pnpm --filter @unyx-commerce/backend build

RUN mkdir -p /data/uploads /data/private && chown -R node:node /data

ENV NODE_ENV=production

USER node

EXPOSE 3000

# Las migraciones y el seed NO se ejecutan aquí.
# Se aplican de manera controlada durante el despliegue.
# El runtime usa Node directamente (no invoca pnpm/Corepack ni descargas en línea).

CMD ["node", "apps/backend/dist/server.js"]
