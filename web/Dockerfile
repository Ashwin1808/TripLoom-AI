FROM node:24-alpine AS deps
WORKDIR /app
COPY --chmod=0444 package*.json ./
RUN --mount=type=secret,id=corp_ca if [ -f /run/secrets/corp_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/corp_ca; fi; \
    npm ci --omit=dev --ignore-scripts --no-fund --no-audit
# The runtime needs the Node binary and its shared libraries, without the build toolchain.
FROM alpine:3.25
RUN --mount=type=secret,id=corp_ca if [ -f /run/secrets/corp_ca ]; then export SSL_CERT_FILE=/run/secrets/corp_ca; fi; \
    apk --no-cache upgrade && apk --no-cache add libstdc++ ca-certificates
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --chmod=0444 package.json ./
COPY --chmod=0555 fonts/ ./fonts/
COPY --chmod=0555 art/ ./art/
COPY --chmod=0444 *.woff2 Inter-OFL.txt *.jpg *.svg *.html *.css *.mjs guides.json films.json schema.sql ./
USER 10001:10001
CMD ["node","server.mjs"]
