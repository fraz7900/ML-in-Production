# The Yaarian backend (T-051 H1). Build from projects/yaarian, whose .dockerignore lets only the needed files in:
#   docker build -f services/backend/Dockerfile -t yaarian-backend:t051-h1 .
# Node 24 as in .nvmrc, pinned by the digest of the multi-platform tag.
ARG NODE_IMAGE=node:24.23.0-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143

FROM ${NODE_IMAGE} AS manifests
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY services/backend/package.json services/backend/
COPY apps/mobile/package.json apps/mobile/

FROM manifests AS build
RUN npm ci --ignore-scripts --workspace @yaarian/shared --workspace @yaarian/backend
COPY tsconfig.base.json ./
COPY packages/shared/ packages/shared/
COPY services/backend/ services/backend/
RUN npm run build -w @yaarian/backend

# Runtime packages only; nothing that was only needed to install them stays. `--omit=dev` alone leaves dev tools of the
# backend behind (typescript among them), so the script removes what no runtime dependency reaches.
FROM manifests AS runtime-packages
COPY scripts/prune-runtime.mjs /tmp/
RUN npm ci --omit=dev --ignore-scripts --workspace @yaarian/shared --workspace @yaarian/backend \
  && rm -r apps package-lock.json .npmrc \
  && node /tmp/prune-runtime.mjs /app

FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app
# Everything stays owned by root: the server can read it and cannot change it.
COPY --from=runtime-packages /app ./
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/services/backend/dist services/backend/dist
COPY services/backend/migrations services/backend/migrations
WORKDIR /app/services/backend
USER node
# No shell in between: node is process 1 and gets SIGTERM itself. DEPLOY_ENV has no default on purpose.
CMD ["node", "dist/index.js"]
