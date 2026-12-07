# Static RFC site for vault.scrolls.org.
# Build from the repository root, since the site reads rfcs/ and requirements.yaml:
#   docker build -f site/Dockerfile -t atproto-vault-site .
# TLS is terminated by the hosting platform; the container serves HTTP on 8080.

FROM node:24-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY site/package.json site/
RUN npm ci --workspace site --include-workspace-root=false --no-audit --no-fund
COPY requirements.yaml ./
COPY rfcs rfcs
COPY site site
RUN cd site && npx astro build

FROM caddy:2-alpine
COPY site/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/site/dist /srv
USER nobody
EXPOSE 8080
