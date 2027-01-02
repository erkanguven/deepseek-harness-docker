# DeepSeek Harness Docker

[![Build and publish container image](https://github.com/erkanguven/deepseek-harness-docker/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/erkanguven/deepseek-harness-docker/actions/workflows/docker-publish.yml)

[Türkçe README](README.tr.md)

A lean, persistent, `linux/arm64`-focused Docker wrapper for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`@deepseek-ai/dsh`).

## Features

- **Base & Core:** `node:24-bookworm-slim` (digest-pinned, Node `24.24.0`), `@deepseek-ai/dsh@0.4.0-rc.2` (`ARG DSH_VERSION`), `pnpm`, `uv:0.14.0`, `tini`, and non-root `node` (UID 1000).
- **Unpatched Full Remote Access:** Full Web UI and RPC/WebSocket behind an authenticated HTTPS reverse proxy or Cloudflare Tunnel via `DSH_TRUSTED_HOSTS`.
- **Single-Source Plugin Ecosystem:** All 7 preinstalled plugins are pinned by full commit SHA from `erkanguven/*` repositories into the `web` profile (see table below).
- **Tooling:** `bash`, `ca-certificates`, `chromium-headless-shell` (with `chromium` symlink and `chromium-nosandbox` wrapper), `curl`, `dnsutils`, `file`, `git`, `iproute2`, `jq`, `less`, `netcat-openbsd`, `openssh-client`, `poppler-utils`, `procps`, `python3` (`pillow`, `pillow-heif`, `openpyxl`, `python-docx`, `python-pptx`, `pypdf`, `pyyaml`, `requests`), `ripgrep`, `sqlite3`, `tesseract-ocr`, `tesseract-ocr-tur`, `tini`, `tzdata`, `unzip`, `vim-tiny`, `wget`, `zip`, `uv`, `uvx` (excludes `sudo` and `build-essential`).
- **Split Persistence:** Separate `dsh_home` (including `$DSH_AGENTS_HOME=/home/node/.dsh/.agents`), `dsh_magpie`, `dsh_sessions`, `dsh_attachments`, and `dsh_workspace` volumes so wiping `dsh_home` for a clean profile upgrade preserves Magpie accounts/plugins, chat history/attachments, and `/workspace` files.

> [!TIP]
> **Upgrading from DSH `0.3.x`?** A populated `dsh_home` volume shadows the image's preinstalled `/home/node/.dsh/profiles/web` plugins. To pick up the baked-in DSH `0.4` plugin versions cleanly, recreate only the `dsh_home` volume (keeping `dsh_magpie`, `dsh_sessions`, `dsh_attachments`, and `dsh_workspace` intact).

## Ecosystem (Preinstalled Plugins)

This repository is the central distribution hub. Every plugin is installed via `github:erkanguven/<repo>#<commit-sha>`:

| Plugin | Type | Upstream | Summary |
|---|---|---|---|
| [`erkanguven/dsh-urnetwork-proxy`](https://github.com/erkanguven/dsh-urnetwork-proxy) | **Original** | — | `v0.3.0` — URnetwork proxy panel, live country switching, Rotate IP, connection-scoped IPPure residential `Clean IP` & country verification, hardened two-strike `Auto-Heal`, per-instance client isolation, and fail-closed bridge (`127.0.0.1:3089`). |
| [`erkanguven/dsh-web-search-magpie`](https://github.com/erkanguven/dsh-web-search-magpie) | **Original** | — | `v0.1.1` — Search provider wiring embedded Magpie search APIs into DSH's native `web_search` tool without duplicate tools. |
| [`erkanguven/dsh-better-sessions`](https://github.com/erkanguven/dsh-better-sessions) | **Original** | — | `v2.2.0` — Mobile-first `Daily` sessions manager (pins, tags/notes, native DSH `0.4` full-text search, native Markdown `.md` export with iOS PWA share sheet, batch archive/delete) and unified two-tap inline permanent deletion via native `deleteSession()`. |
| [`erkanguven/DSH-better-sidebar`](https://github.com/erkanguven/DSH-better-sidebar) | **Patched Fork** | [`omdsh-dev/DSH-better-sidebar`](https://github.com/omdsh-dev/DSH-better-sidebar) | `v0.37.0` (DSH `0.4` + iOS PWA share download) + file/folder sizes, editor copy/download, touch terminal paste button, and mobile safe-area fixes (`prebuilt` branch). |
| [`erkanguven/dsh-magpie`](https://github.com/erkanguven/dsh-magpie) | **Patched Fork** | [`MuChen969/dsh-magpie-gui`](https://github.com/MuChen969/dsh-magpie-gui) | `v1.4.5` (`v1.0.7` base) + Linux ARM64/x64 headless engine, adopted PID liveness watch, reverse-proxy 403 & plugin iframe fixes, smart catalog-backed mobile model-chip layout, hardened `host/model-sync.js` auto-sync, official Settings `Load models` button, and proxy pass-through. |
| [`erkanguven/dsh-web-password-auth`](https://github.com/erkanguven/dsh-web-password-auth) | **Minimal Fork** | [`Lstions/dsh-web-password-auth`](https://github.com/Lstions/dsh-web-password-auth) | `v0.9.0` + DSH `0.4` `engines.dsh` compatibility — Web UI password login, persistent session, and optional TOTP. |
| [`erkanguven/dsh-ego-browser`](https://github.com/erkanguven/dsh-ego-browser) | **Upstream Fork** | [`omdsh-dev/dsh-ego-browser`](https://github.com/omdsh-dev/dsh-ego-browser) | `v0.18.0` — Agent browser plugin (headless Chromium with `residentExecutor: true` default). |

## Image

```bash
docker pull ghcr.io/erkanguven/deepseek-harness:master
```

## Quick Start (Docker Compose / Portainer)

```yaml
services:
  deepseek-harness:
    image: ghcr.io/erkanguven/deepseek-harness:master
    container_name: deepseek-harness
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true
    ports:
      - "127.0.0.1:3080:3080"
    environment:
      - DSH_TRUSTED_HOSTS=dsh.example.com
      - DSH_TELEMETRY_DISABLED=1
    mem_limit: 6g
    shm_size: 512m
    pids_limit: 1024
    volumes:
      - dsh_home:/home/node/.dsh
      - dsh_magpie:/home/node/.dsh/dsh-magpie-engine
      - dsh_sessions:/home/node/.dsh/sessions
      - dsh_attachments:/home/node/.dsh/attachments
      - dsh_workspace:/workspace

volumes:
  dsh_home:
  dsh_magpie:
  dsh_sessions:
  dsh_attachments:
  dsh_workspace:
```

> [!WARNING]
> Always bind the container port to `127.0.0.1` only, and expose it behind an authenticated HTTPS reverse proxy or Cloudflare Tunnel (Zero Trust).

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `DEEPSEEK_API_KEY` | empty | DeepSeek API key (can also be configured in the UI). |
| `DEEPSEEK_API_KEY_FILE` | empty | Read API key from a secret file (when `DEEPSEEK_API_KEY` is empty). |
| `DEEPSEEK_BASE_URL` | upstream default | Custom OpenAI/DeepSeek-compatible API endpoint. |
| `DSH_PORT` | `3080` | In-container TCP bridge port. |
| `DSH_INTERNAL_PORT` | `3081` | `dsh web` loopback port (must differ from `DSH_PORT`). |
| `DSH_TRUSTED_HOSTS` | empty | Reverse proxy / tunnel hostnames (comma-separated `host[:port]`). |
| `DSH_WEB_AUTH_USERNAME` | `admin` | Web UI username seeded on first boot (when password is set). |
| `DSH_WEB_AUTH_PASSWORD` | empty | Web UI password seeded on first boot (min 8 chars; never overwrites existing account, cleared from env on start). |
| `DSH_WEB_AUTH_PASSWORD_FILE` | empty | Read Web UI password from a secret file. |
| `DSH_URNETWORK_API_KEY` | empty | URnetwork `urn_...` API key seeded on first boot (never overwrites existing file, cleared from env on start). |
| `DSH_URNETWORK_API_KEY_FILE` | empty | Read URnetwork key from a secret file. |
| `DSH_TELEMETRY_DISABLED` | `1` | Disable telemetry. |
| `DSH_MEM_LIMIT` | `6g` | Container RAM limit for `compose.yaml`. |
| `TZ` | `Europe/Istanbul` | Container timezone (`tzdata` installed). |

## Local Build

```bash
docker build -t deepseek-harness:local .
DEEPSEEK_HARNESS_IMAGE=deepseek-harness:local docker compose up --build -d
```

## License

MIT. The Docker wrapper code in this repository is MIT-licensed; adapted from [AlliotTech/deepseek-harness-docker](https://github.com/AlliotTech/deepseek-harness-docker).
