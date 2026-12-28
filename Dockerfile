FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/*
COPY requirements.txt ./
RUN python3 -m venv /opt/titan-venv && /opt/titan-venv/bin/pip install --no-cache-dir -r requirements.txt
ENV TITAN_PYTHON=/opt/titan-venv/bin/python
COPY package.json ./
COPY src src
COPY migrations migrations
COPY public public
COPY docs docs
COPY scripts scripts
COPY ml ml
COPY datasets datasets
RUN mkdir -p /app/data && chown -R node:node /app
USER node
ENV TITAN_HOST=0.0.0.0 TITAN_INLINE_WORKER=1 TITAN_DB=/app/data/titan.sqlite PORT=8080
EXPOSE 8080
CMD ["node","src/server.mjs"]
