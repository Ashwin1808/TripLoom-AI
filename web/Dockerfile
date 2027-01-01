FROM node:24-alpine AS deps
WORKDIR /app
COPY --chmod=0444 package*.json ./
RUN --mount=type=secret,id=corp_ca if [ -f /run/secrets/corp_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/corp_ca; fi; \
    npm ci --omit=dev --ignore-scripts --no-fund --no-audit
FROM node:24-alpine
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --chmod=0444 package.json ./
COPY --chmod=0444 *.jpg *.svg index.html *.css *.mjs guides.json films.json schema.sql ./
USER node
CMD ["node","server.mjs"]
