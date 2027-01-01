# syntax=docker/dockerfile:1.7

# Pin the multi-platform image index for reproducible builds.
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
ARG UV_IMAGE=ghcr.io/astral-sh/uv:0.14.0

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

ARG DSH_VERSION=0.4.0-rc.2
RUN test "$(node --print "require('./package.json').dependencies['@deepseek-ai/dsh']")" = "${DSH_VERSION}" \
    && npm ci --omit=dev --no-audit --no-fund \
    && npm cache clean --force

FROM ${NODE_IMAGE} AS runtime

ARG DSH_VERSION=0.4.0-rc.2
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
    && printf '#!/bin/sh\nexec /usr/bin/chromium-headless-shell --no-sandbox --disable-dev-shm-usage --disable-gpu "$@"\n' \
       > /usr/local/bin/chromium-nosandbox \
    && chmod +x /usr/local/bin/chromium-nosandbox \
    && uv pip install --system --break-system-packages --no-cache --only-binary=:all: pillow pillow-heif openpyxl python-docx python-pptx pypdf pyyaml requests

ENV LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    DSH_HOME=/home/node/.dsh \
    DSH_AGENTS_HOME=/home/node/.dsh/.agents \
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

RUN mkdir -p /home/node/.dsh/.ssh /home/node/.dsh/.agents /home/node/.dsh/dsh-magpie-engine /home/node/.dsh/sessions /home/node/.dsh/attachments /workspace \
    && chmod 700 /home/node/.dsh/.ssh \
    && ln -sfn /home/node/.dsh/.ssh /home/node/.ssh \
    && chown -R node:node /home/node/.dsh /workspace \
    && chown -h node:node /home/node/.ssh

USER node

ARG DSH_WEB_PASSWORD_AUTH_REF=db91f977cc2d40850a2f0cd171a69cfa83267dab
ARG DSH_EGO_BROWSER_REF=c6b72aad1409a2b8b0912fc7f7f1b69b0697f212
ARG DSH_BETTER_SIDEBAR_REF=9b8558af03a9085de3ba64c3f5d96f0450fb5c1a
ARG DSH_BETTER_SESSIONS_REF=3dd6792cbd8773d8182ec1b16ef9e0006e5b5420
ARG DSH_MAGPIE_REF=49874475f7423ded1737771df8da88ba748f4f06
ARG DSH_WEB_SEARCH_MAGPIE_REF=1a00e346cefd0b3084ce300e3b8a6d256465e277
ARG DSH_URNETWORK_PROXY_REF=7da157878dac981d8ed082379def5100034f2bd3
RUN dsh plugin --profile web add "github:erkanguven/dsh-web-password-auth#${DSH_WEB_PASSWORD_AUTH_REF}" \
    && dsh plugin --profile web add "github:erkanguven/dsh-ego-browser#${DSH_EGO_BROWSER_REF}" \
    && dsh plugin --profile web add "github:erkanguven/DSH-better-sidebar#${DSH_BETTER_SIDEBAR_REF}" \
    && dsh plugin --profile web add "github:erkanguven/dsh-better-sessions#${DSH_BETTER_SESSIONS_REF}" \
    && dsh plugin --profile web add "github:erkanguven/dsh-magpie#${DSH_MAGPIE_REF}" \
    && dsh plugin --profile web add "github:erkanguven/dsh-web-search-magpie#${DSH_WEB_SEARCH_MAGPIE_REF}" \
    && dsh plugin --profile web add "github:erkanguven/dsh-urnetwork-proxy#${DSH_URNETWORK_PROXY_REF}" \
    && rm -rf /tmp/.cache

EXPOSE 3080

# The web server requires browser authentication: an unauthenticated GET /
# answers 200 (password login page) or 401 (native launch-token auth) once
# ready. Reject 5xx responses and connection failures as unhealthy.
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=6 \
  CMD ["node", "-e", "const p=process.env.DSH_PORT||'3080';fetch('http://127.0.0.1:'+p+'/').then((r)=>process.exit(r.status===200||r.status===401?0:1)).catch(()=>process.exit(1))"]

ENTRYPOINT ["tini", "--", "node", "/usr/local/bin/docker-entrypoint.mjs"]
CMD ["web"]
