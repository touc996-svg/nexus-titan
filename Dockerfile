# syntax=docker/dockerfile:1
# Builders contain package managers. Only compiled/interpreted runtime artifacts
# are copied to the final stage; npm's bundled tar/promzard never ship in runtime.
ARG NODE_BUILD_IMAGE=node:24-trixie-slim
ARG OS_IMAGE=debian:trixie-slim
FROM ${NODE_BUILD_IMAGE} AS node-deps
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --include=optional --ignore-scripts && npm cache clean --force \
    && node --input-type=module -e "await import('pg'); await import('@simplewebauthn/server')"

FROM ${OS_IMAGE} AS python-deps
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /build/requirements.txt
RUN python3 -m venv /opt/titan-venv \
    && /opt/titan-venv/bin/python -m pip install --no-cache-dir --only-binary=:all: -r /build/requirements.txt \
    && /opt/titan-venv/bin/python -m pip uninstall -y setuptools wheel pip \
    && /opt/titan-venv/bin/python -c 'import numpy, PIL; import importlib.util as u; assert u.find_spec("setuptools") is None and u.find_spec("pip") is None'

FROM ${OS_IMAGE} AS runtime
WORKDIR /app
# Debian tracker identifies fixes for the reported bookworm SQLite/zlib CVEs
# in trixie. Require the minimum patched SQLite lineage at build time.
RUN apt-get update && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends ca-certificates python3 libstdc++6 libatomic1 \
    && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libsqlite3-0)" ge '3.46.1-7+deb13u2' \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1000 titan && useradd --uid 1000 --gid 1000 --no-create-home --shell /usr/sbin/nologin titan \
    && mkdir -p /app/data && chown 1000:1000 /app/data
COPY --from=node-deps /usr/local/bin/node /usr/local/bin/node
COPY --from=node-deps /build/node_modules /app/node_modules
COPY --from=python-deps /opt/titan-venv /opt/titan-venv
COPY package.json package-lock.json ./
COPY src src
COPY migrations migrations
COPY public public
COPY docs docs
COPY scripts scripts
COPY ml ml
COPY datasets datasets
# Source/dependencies remain root-owned and read-only under the pilot runtime.
RUN test ! -e /usr/local/bin/npm && test ! -d /usr/local/lib/node_modules/npm \
    && node --input-type=module -e "await import('pg');await import('@simplewebauthn/server');await import('node:sqlite')" \
    && /opt/titan-venv/bin/python -c 'import numpy,PIL;import importlib.util as u;assert u.find_spec("setuptools") is None and u.find_spec("pip") is None'
USER 1000:1000
ENV TITAN_PYTHON=/opt/titan-venv/bin/python TITAN_HOST=0.0.0.0 TITAN_INLINE_WORKER=1 TITAN_DB=/app/data/titan.sqlite PORT=8080 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=3s --start-period=30s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node","src/server.mjs"]
