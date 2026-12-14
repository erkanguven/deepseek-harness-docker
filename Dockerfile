# syntax=docker/dockerfile:1.7

# Pin the multi-platform image index. Dependabot keeps the digest current.
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
ARG UV_IMAGE=ghcr.io/astral-sh/uv:latest

FROM ${UV_IMAGE} AS uv

FROM ${NODE_IMAGE} AS dependencies

WORKDIR /opt/deepseek-harness

# Native npm dependencies have prebuilt Linux artifacts, while these packages
# keep a source-build fallback available when an upstream artifact changes.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
      g++ \
      make \
      python3 \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./

ARG DSH_VERSION=0.3.0-rc.1
RUN test "$(node --print "require('./package.json').dependencies['@deepseek-ai/dsh']")" = "${DSH_VERSION}" \
    && npm ci --omit=dev --no-audit --no-fund \
    && npm cache clean --force

FROM ${NODE_IMAGE} AS runtime

ARG DSH_VERSION=0.3.0-rc.1
ARG VCS_REF=""
ARG BUILD_DATE=""

LABEL org.opencontainers.image.title="DeepSeek Harness" \
      org.opencontainers.image.description="Unofficial, production-oriented container image for DeepSeek Harness" \
      org.opencontainers.image.url="https://github.com/erkanguven/deepseek-harness-docker" \
      org.opencontainers.image.documentation="https://github.com/erkanguven/deepseek-harness-docker#readme" \
      org.opencontainers.image.source="https://github.com/erkanguven/deepseek-harness-docker" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${DSH_VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.created="${BUILD_DATE}" \
      io.deepseek-harness.upstream.source="https://github.com/deepseek-ai/deepseek-harness" \
      io.deepseek-harness.upstream.version="${DSH_VERSION}"

# Keep the runtime small but useful for the built-in coding-agent tools.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
      bash \
      ca-certificates \
      chromium-headless-shell \
      curl \
      dnsutils \
      file \
      fonts-dejavu-core \
      fonts-liberation \
      fonts-noto-color-emoji \
      fonts-wqy-microhei \
      git \
      iproute2 \
      jq \
      less \
      netcat-openbsd \
      openssh-client \
      poppler-utils \
      procps \
      python3 \
      python3-pip \
      python3-venv \
      ripgrep \
      sqlite3 \
      tesseract-ocr \
      tesseract-ocr-tur \
      tini \
      tzdata \
      unzip \
      vim-tiny \
      wget \
      zip \
    && rm -rf /var/lib/apt/lists/*

COPY --from=uv /uv /uvx /usr/local/bin/

RUN ln -sfn /usr/bin/chromium-headless-shell /usr/local/bin/chromium \
    && printf '#!/bin/sh\nexec /usr/bin/chromium-headless-shell --no-sandbox --disable-dev-shm-usage "$@"\n' \
       > /usr/local/bin/chromium-nosandbox \
    && chmod +x /usr/local/bin/chromium-nosandbox \
    && uv pip install --system --break-system-packages --no-cache --only-binary=:all: pillow pillow-heif openpyxl python-docx python-pptx pypdf

ENV LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    DSH_HOME=/home/node/.dsh \
    DSH_PORT=3080 \
    DSH_INTERNAL_PORT=3081 \
    DSH_TELEMETRY_DISABLED=1 \
    XDG_CONFIG_HOME=/home/node/.dsh/.config \
    XDG_STATE_HOME=/home/node/.dsh/.local/state \
    XDG_DATA_HOME=/home/node/.dsh/.local/share \
    XDG_CACHE_HOME=/tmp/.cache \
    NPM_CONFIG_AUDIT=false \
    NPM_CONFIG_PREFIX=/home/node/.dsh/.npm-global \
    NPM_CONFIG_CACHE=/tmp/.cache/npm \
    NPM_CONFIG_USERCONFIG=/home/node/.dsh/.npmrc \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    PNPM_HOME=/home/node/.dsh/.local/share/pnpm \
    PNPM_STORE_DIR=/tmp/.cache/pnpm/store \
    UV_CACHE_DIR=/tmp/.cache/uv \
    UV_TOOL_BIN_DIR=/home/node/.dsh/.local/bin \
    PIP_CACHE_DIR=/tmp/.cache/pip \
    PYTHONUSERBASE=/home/node/.dsh/.local \
    GIT_CONFIG_GLOBAL=/home/node/.dsh/.gitconfig \
    HISTFILE=/home/node/.dsh/.bash_history \
    LESSHISTFILE=/home/node/.dsh/.lesshst \
    CHROME_PATH=/usr/bin/chromium-headless-shell \
    PUPPETEER_SKIP_DOWNLOAD=1 \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-headless-shell \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    EGO_LINUX_CHROME=/usr/local/bin/chromium-nosandbox \
    EGO_LINUX_HEADLESS=1 \
    PATH=/opt/deepseek-harness/node_modules/.bin:/home/node/.dsh/.local/bin:/home/node/.dsh/.npm-global/bin:/home/node/.dsh/.local/share/pnpm:${PATH}

WORKDIR /workspace

COPY --from=dependencies --chown=node:node /opt/deepseek-harness /opt/deepseek-harness
COPY --chown=node:node docker-entrypoint.mjs urnetwork-bridge.mjs /usr/local/bin/

RUN mkdir -p /home/node/.dsh/.ssh /workspace \
    && chmod 700 /home/node/.dsh/.ssh \
    && ln -sfn /home/node/.dsh/.ssh /home/node/.ssh \
    && chown -R node:node /home/node/.dsh /workspace \
    && chown -h node:node /home/node/.ssh

USER node

ARG DSH_WEB_PASSWORD_AUTH_VERSION=0.8.3
ARG DSH_EGO_BROWSER_VERSION=0.17.1
ARG DSH_BETTER_SIDEBAR_REF=b79b70ba1a5d098d8e3eaa98d0b98b8bbd4b8b72
ARG DSH_SESSION_WIPE_REF=9f4dbb47e293ed627b91a985ea328c971f99c31d
ARG DSH_MAGPIE_REF=dc637c9d8635658d5b37982c83509a9f73c5753f
ARG DSH_URNETWORK_PROXY_REF=5ea8c73d189d2a4236c3637f591c8f59bec0c1fe
RUN dsh plugin --profile web allow-version "dsh-web-password-auth@${DSH_WEB_PASSWORD_AUTH_VERSION}" --dsh-version "${DSH_VERSION}" --accept-risk \
    && dsh plugin --profile web allow-version "dsh-session-wipe@1.0.0" --dsh-version "${DSH_VERSION}" --accept-risk \
    && dsh plugin --profile web add "dsh-web-password-auth@${DSH_WEB_PASSWORD_AUTH_VERSION}" \
    && dsh plugin --profile web add "dsh-ego-browser@${DSH_EGO_BROWSER_VERSION}" \
    && dsh plugin --profile web add "github:erkanguven/DSH-better-sidebar#${DSH_BETTER_SIDEBAR_REF}" \
    && dsh plugin --profile web add "github:erkanguven/dsh-session-wipe#${DSH_SESSION_WIPE_REF}" \
    && dsh plugin --profile web add "github:erkanguven/dsh-magpie#${DSH_MAGPIE_REF}" \
    && dsh plugin --profile web add "github:erkanguven/dsh-urnetwork-proxy#${DSH_URNETWORK_PROXY_REF}" \
    && rm -rf /tmp/.cache

EXPOSE 3080

# The web server requires browser authentication since upstream 0.2.0: an
# unauthenticated GET / answers 401 once the full stack is serving, so any
# HTTP response means healthy and only a connection failure means unhealthy.
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=6 \
  CMD ["node", "-e", "const p=process.env.DSH_PORT||'3080';fetch('http://127.0.0.1:'+p+'/').then(()=>process.exit(0)).catch(()=>process.exit(1))"]

ENTRYPOINT ["tini", "--", "node", "/usr/local/bin/docker-entrypoint.mjs"]
CMD ["web"]
