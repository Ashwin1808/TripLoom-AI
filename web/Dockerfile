FROM node:24-alpine
WORKDIR /app
COPY --chmod=0444 *.jpg index.html server.mjs ./
USER node
CMD ["node","server.mjs"]
