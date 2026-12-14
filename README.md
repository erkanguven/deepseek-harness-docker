# DeepSeek Harness Docker

[![Build and publish container image](https://github.com/erkanguven/deepseek-harness-docker/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/erkanguven/deepseek-harness-docker/actions/workflows/docker-publish.yml)

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`@deepseek-ai/dsh`) için `linux/arm64` odaklı, sade ve kalıcı Docker wrapper imajı.

## Özellikler

- **Taban ve Çekirdek:** `node:24-bookworm-slim` (digest sabitli), `@deepseek-ai/dsh@0.3.0-rc.1` (`ARG DSH_VERSION`), `tini` ve non-root `node` (UID 1000).
- **Yamasız Tam Uzak Erişim:** Upstream `dsh web` davranışını kısıtlayan ek yamalar kaldırılmıştır. `DSH_TRUSTED_HOSTS` ile birlikte kimlik doğrulamalı bir HTTPS reverse proxy / Cloudflare Tunnel arkasında tam Web UI ve RPC/WebSocket erişimi sunar.
- **Ön-Kurulu Eklentiler:** `dsh-web-password-auth@0.8.3`, `dsh-ego-browser@0.17.1`, `dsh-better-sidebar` (`github:erkanguven/DSH-better-sidebar`, `v0.35.1` + dosya/klasör boyutu & indir/kopyala butonları), `dsh-session-wipe` (`github:erkanguven/dsh-session-wipe`), `dsh-magpie` (`github:erkanguven/dsh-magpie`), `dsh-urnetwork-proxy` (`github:erkanguven/dsh-urnetwork-proxy`, yerleşik fail-closed yerel proxy köprüsü ile `web` profiline ön-kurulu).
- **Araç Seti:** `bash`, `ca-certificates`, `chromium-headless-shell` (`chromium` symlink'i ve `--no-sandbox` için `chromium-nosandbox` wrapper'ı ile), `curl`, `dnsutils`, `file`, `fonts-dejavu-core`, `fonts-liberation`, `fonts-noto-color-emoji`, `fonts-wqy-microhei`, `git`, `iproute2`, `jq`, `less`, `netcat-openbsd`, `openssh-client`, `poppler-utils`, `procps`, `python3` (`pillow`, `pillow-heif`, `openpyxl`, `python-docx`, `python-pptx`, `pypdf`), `python3-pip`, `python3-venv`, `ripgrep`, `sqlite3`, `tesseract-ocr`, `tesseract-ocr-tur`, `tini`, `tzdata`, `unzip`, `vim-tiny`, `wget`, `zip`, `uv`, `uvx`. (`sudo` ve `build-essential` içermez; `CHROME_PATH`, `PUPPETEER_EXECUTABLE_PATH`, `EGO_LINUX_CHROME` ve `EGO_LINUX_HEADLESS` hazır tanımlıdır.)
- **Tek Volume Tam Kalıcılık (`/home/node/.dsh`):** DSH verileri, eklentiler, XDG ayar/veri dizinleri, `npm`/`pnpm`/`uv`/`pip` araçları, `git` ayarları, `bash`/`less` geçmişi ve `/home/node/.ssh` symlink'i tek bir volume (`dsh-home`) altında saklanır. Paket yöneticisi/XDG önbellekleri `/tmp/.cache` altındadır; `dsh-ego-browser` (`ego-lite-linux`) state/data dizinleri Landlock uyumu için entrypoint tarafından `/workspace/.ego-real` altına otomatik symlink'lenir.

## İmaj

```bash
docker pull ghcr.io/erkanguven/deepseek-harness:0.3.0-rc.1
```

## Hızlı Başlangıç (Docker Compose / Portainer)

```yaml
services:
  deepseek-harness:
    image: ghcr.io/erkanguven/deepseek-harness:0.3.0-rc.1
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
      - dsh_workspace:/workspace

volumes:
  dsh_home:
  dsh_workspace:
```

> [!WARNING]
> Konteyner portunu her zaman host üzerinde yalnızca `127.0.0.1` arayüzüne bağlayın ve dış erişim için kimlik doğrulamalı bir HTTPS reverse proxy veya Cloudflare Tunnel (Zero Trust) kullanın.

## Ortam Değişkenleri

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `DEEPSEEK_API_KEY` | boş | DeepSeek API anahtarı (arayüzden de tanımlanabilir). |
| `DEEPSEEK_API_KEY_FILE` | boş | API anahtarını secret dosyasından okur (`DEEPSEEK_API_KEY` boşsa). |
| `DEEPSEEK_BASE_URL` | upstream varsayılanı | Özel OpenAI/DeepSeek uyumlu API adresi. |
| `DSH_PORT` | `3080` | Konteyner içi TCP köprüsü portu. |
| `DSH_INTERNAL_PORT` | `3081` | `dsh web` loopback portu (`DSH_PORT` ile farklı olmalı). |
| `DSH_TRUSTED_HOSTS` | boş | Reverse proxy / tünel alan adları (virgülle ayrılmış `host[:port]`). |
| `DSH_WEB_AUTH_USERNAME` | `admin` | İlk açılışta otomatik oluşturulacak Web UI kullanıcı adı (şifre tanımlıysa). |
| `DSH_WEB_AUTH_PASSWORD` | boş | İlk açılışta Web UI hesabı oluşturur (en az 8 karakter; mevcut hesabı ezmez, başlangıçta ortamdan temizlenir). |
| `DSH_WEB_AUTH_PASSWORD_FILE` | boş | Web UI şifresini secret dosyasından okur (`DSH_WEB_AUTH_PASSWORD` boşsa). |
| `DSH_TELEMETRY_DISABLED` | `1` | Telemetriyi kapatır. |
| `DSH_MEM_LIMIT` | `6g` | `compose.yaml` için konteyner RAM limiti. |
| `TZ` | `Europe/Istanbul` | Konteyner saat dilimi (`tzdata` kurulu). |

## Lokal Build

```bash
docker build -t deepseek-harness:local .
DEEPSEEK_HARNESS_IMAGE=deepseek-harness:local docker compose up --build -d
```

## Lisans

Bu repository'deki Docker wrapper kodu MIT Lisansı altındadır. [AlliotTech/deepseek-harness-docker](https://github.com/AlliotTech/deepseek-harness-docker) temel alınarak özelleştirilmiştir.
