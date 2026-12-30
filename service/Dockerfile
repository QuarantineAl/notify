# syntax=docker/dockerfile:1
# Built from the repository root (the npm workspace and its one lock file):
#   docker build -f service/Dockerfile .

# Exact versions so two builds of the same commit are identical. Bump them on
# purpose, together: the Alpine release is the one the node image is built on.
ARG NODE_IMAGE=node:26.15.1-alpine3.25
ARG ALPINE_IMAGE=alpine:3.25.1

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY service/package.json service/
COPY admin/package.json admin/
# The cache mount keeps npm's downloads between builds.
RUN --mount=type=cache,target=/root/.npm npm ci --workspace notify-service --workspace notify-admin --include-workspace-root=false
COPY tsconfig.base.json ./
COPY service service
# The page shares a few files with service/src, so it is built beside it.
COPY admin admin
RUN npm run build --workspace notify-service --workspace notify-admin

# Only what runs: a fresh install without dev dependencies (npm prune leaves
# some behind in a workspace).
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY service/package.json service/
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --workspace notify-service --include-workspace-root=false

# The running image is plain Alpine plus the node binary: no npm, yarn or
# corepack, which are never used at runtime.
FROM ${ALPINE_IMAGE}
RUN apk add --no-cache libstdc++ libgcc libatomic \
  && addgroup -g 1000 node && adduser -u 1000 -G node -s /bin/sh -D node
COPY --from=build /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/service/package.json ./service/
COPY --from=build /app/service/dist ./service/dist
# Migrations, applied on start (src/db/database.ts).
COPY --from=build /app/service/drizzle ./service/drizzle
# The owner's page, for ROLE=admin (src/admin/page.ts): plain files, with the
# licenses of what is in them. What built them stays behind.
COPY --from=build /app/admin/dist ./admin/dist
WORKDIR /app/service
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
