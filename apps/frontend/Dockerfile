FROM node:22-alpine AS builder

WORKDIR /workspace

RUN corepack enable

ARG VITE_API_URL
ARG VITE_APP_NAME
ARG VITE_PAO_PREVIEW_URL
ARG VITE_UPLOAD_TIMEOUT_MS
ARG VITE_DOWNLOAD_TIMEOUT_MS
ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_APP_NAME=${VITE_APP_NAME}
ENV VITE_PAO_PREVIEW_URL=${VITE_PAO_PREVIEW_URL}
ENV VITE_UPLOAD_TIMEOUT_MS=${VITE_UPLOAD_TIMEOUT_MS}
ENV VITE_DOWNLOAD_TIMEOUT_MS=${VITE_DOWNLOAD_TIMEOUT_MS}

COPY package.json ./
COPY pnpm-workspace.yaml ./
COPY pnpm-lock.yaml ./
COPY turbo.json ./

COPY apps/frontend/package.json ./apps/frontend/package.json
COPY packages/shared-schemas/package.json ./packages/shared-schemas/package.json
COPY packages/shared-types/package.json ./packages/shared-types/package.json
COPY packages/eslint-config/package.json ./packages/eslint-config/package.json

RUN pnpm install --frozen-lockfile

COPY apps/frontend ./apps/frontend
COPY packages ./packages

RUN pnpm --filter @unyx-commerce/shared-schemas --filter @unyx-commerce/shared-types build

RUN pnpm --filter @unyx-commerce/frontend build

# ==========================================
# Production
# ==========================================
FROM nginx:alpine

COPY --from=builder /workspace/apps/frontend/dist /usr/share/nginx/html
COPY apps/frontend/nginx-logging.conf /etc/nginx/conf.d/00-unyx-logging.conf
COPY apps/frontend/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
