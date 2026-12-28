FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY src src
COPY migrations migrations
COPY public public
COPY docs docs
COPY scripts scripts
RUN mkdir -p /app/data && chown -R node:node /app
USER node
ENV TITAN_HOST=0.0.0.0 TITAN_INLINE_WORKER=1 TITAN_DB=/app/data/titan.sqlite PORT=8080
EXPOSE 8080
CMD ["node","src/server.mjs"]
