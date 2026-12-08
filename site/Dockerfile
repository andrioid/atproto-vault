# Static RFC site for vault.scrolls.org.
# Build from the repository root, since the site reads rfcs/ and requirements.yaml
# and its demo page bundles the core, crypto and extension UI packages:
#   docker build -f site/Dockerfile -t atproto-vault-site .
# TLS is terminated by the hosting platform; the container serves HTTP on 8080.

FROM node:24-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY site/package.json site/
COPY packages/core/package.json packages/core/
COPY packages/crypto/package.json packages/crypto/
COPY apps/browser-extension/package.json apps/browser-extension/
RUN npm ci --workspace site --workspace packages/core --workspace packages/crypto \
  --workspace apps/browser-extension --include-workspace-root=false --no-audit --no-fund
COPY packages/core/src packages/core/src
COPY packages/crypto/src packages/crypto/src
COPY apps/browser-extension/src apps/browser-extension/src
COPY requirements.yaml ./
COPY rfcs rfcs
COPY site site
RUN cd site && npx astro build

FROM caddy:2-alpine
COPY site/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/site/dist /srv
USER nobody
EXPOSE 8080
