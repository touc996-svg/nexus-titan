# syntax=docker/dockerfile:1
# Supported glibc LTS runtime; keep the OS package inventory for Trivy.
# The prior Debian build is preserved in Git and in the validated local image.
ARG NODE_BUILD_IMAGE=node:24-trixie-slim
ARG OS_IMAGE=ubuntu:24.04
FROM ${NODE_BUILD_IMAGE} AS node-deps
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --include=optional --ignore-scripts && npm cache clean --force \
    && node --input-type=module -e "await import('pg'); await import('@simplewebauthn/server')" \
    && test -z "$(find node_modules -name '*.node' -print -quit)"

FROM ${OS_IMAGE} AS os-runtime
ENV DEBIAN_FRONTEND=noninteractive
# All runtime and Python builder layers share exactly the same upgraded OS base.
# Use signed Ubuntu repositories and vendor security backports. Do not strip
# dpkg metadata or install packages from unrelated distributions.
RUN . /etc/os-release && test "$ID" = ubuntu && test "$VERSION_ID" = 24.04 \
    && apt-get update && apt-get upgrade -y --with-new-pkgs \
    && apt-get install -y --no-install-recommends ca-certificates python3 libstdc++6 libatomic1 \
    && apt-get clean && rm -rf /var/lib/apt/lists/*
# Required package floors from Canonical advisories (not arbitrary upstream
# version comparisons, and not claims that later CVEs are all fixed).
COPY scripts/ubuntu-security-floors.sh /usr/local/share/titan/ubuntu-security-floors.sh
RUN sh /usr/local/share/titan/ubuntu-security-floors.sh

FROM os-runtime AS python-deps
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /build/requirements.txt
RUN python3 -m venv /opt/titan-venv \
    && /opt/titan-venv/bin/python -m pip install --no-cache-dir --only-binary=:all: -r /build/requirements.txt \
    && /opt/titan-venv/bin/python -m pip uninstall -y setuptools wheel pip \
    && /opt/titan-venv/bin/python -c 'import numpy, PIL; import importlib.util as u; assert u.find_spec("setuptools") is None and u.find_spec("pip") is None'

FROM os-runtime AS runtime
WORKDIR /app
# Ubuntu cloud/base images may reserve UID 1000 for "ubuntu".
# Retain the existing on-disk ownership contract regardless of base image.
RUN if getent passwd 1000 >/dev/null; then \
      test "$(getent passwd 1000 | cut -d: -f1)" = ubuntu && userdel ubuntu; \
    fi \
    && if getent group 1000 >/dev/null; then \
      test "$(getent group 1000 | cut -d: -f1)" = ubuntu && groupmod -n titan ubuntu; \
    else groupadd --gid 1000 titan; fi \
    && useradd --uid 1000 --gid 1000 --no-create-home --shell /usr/sbin/nologin titan \
    && mkdir -p /app/data && chown 1000:1000 /app/data \
    && find / -xdev -type f -perm /6000 -exec chmod a-s {} +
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
COPY scripts/runtime-absence.sh /usr/local/share/titan/runtime-absence.sh
RUN sh scripts/minimize-production-runtime.sh
# Keep application dependencies, package metadata and the previous interface.
# Test the actual Python and Node runtimes in their final filesystem.
RUN test ! -e /usr/local/bin/npm && test ! -d /usr/local/lib/node_modules/npm \
    && node --input-type=module -e "await import('pg');await import('@simplewebauthn/server');await import('node:sqlite')" \
    && /opt/titan-venv/bin/python -c 'import numpy,PIL,sqlite3;import importlib.util as u;assert u.find_spec("setuptools") is None and u.find_spec("pip") is None' \
    && sh /usr/local/share/titan/ubuntu-security-floors.sh
USER 1000:1000
ENV TITAN_PYTHON=/opt/titan-venv/bin/python TITAN_HOST=0.0.0.0 TITAN_INLINE_WORKER=1 TITAN_DB=/app/data/titan.sqlite PORT=8080 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=3s --start-period=30s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node","src/server.mjs"]
