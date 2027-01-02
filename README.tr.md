# DeepSeek Harness Docker

[![Build and publish container image](https://github.com/erkanguven/deepseek-harness-docker/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/erkanguven/deepseek-harness-docker/actions/workflows/docker-publish.yml)

[English README](README.md)

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`@deepseek-ai/dsh`) için `linux/arm64` odaklı, sade ve kalıcı Docker wrapper imajı.

## Özellikler

- **Taban ve Çekirdek:** `node:24-bookworm-slim` (digest sabitli, Node `24.24.0`), `@deepseek-ai/dsh@0.4.0-rc.2` (`ARG DSH_VERSION`), `pnpm`, `uv:0.14.0`, `tini` ve non-root `node` (UID 1000).
- **Yamasız Tam Uzak Erişim:** Upstream `dsh web` davranışını kısıtlayan ek yamalar kaldırılmıştır. `DSH_TRUSTED_HOSTS` ile birlikte kimlik doğrulamalı bir HTTPS reverse proxy / Cloudflare Tunnel arkasında tam Web UI ve RPC/WebSocket erişimi sunar.
- **Tek Kaynaklı Eklenti Ekosistemi:** Tüm ön-kurulu 7 eklenti `erkanguven/*` GitHub depolarından tam commit SHA ile sabitlenerek `web` profiline kurulur (aşağıdaki tabloya bakın).
- **Araç Seti:** `bash`, `ca-certificates`, `chromium-headless-shell` (`chromium` symlink'i ve `--no-sandbox` için `chromium-nosandbox` wrapper'ı ile), `curl`, `dnsutils`, `file`, `fonts-dejavu-core`, `fonts-liberation`, `fonts-noto-color-emoji`, `fonts-wqy-microhei`, `git`, `iproute2`, `jq`, `less`, `netcat-openbsd`, `openssh-client`, `poppler-utils`, `procps`, `python3` (`pillow`, `pillow-heif`, `openpyxl`, `python-docx`, `python-pptx`, `pypdf`, `pyyaml`, `requests`), `python3-pip`, `python3-venv`, `ripgrep`, `sqlite3`, `tesseract-ocr`, `tesseract-ocr-tur`, `tini`, `tzdata`, `unzip`, `vim-tiny`, `wget`, `zip`, `uv`, `uvx`. (`sudo` ve `build-essential` içermez; `CHROME_PATH`, `PUPPETEER_EXECUTABLE_PATH`, `EGO_LINUX_CHROME` ve `EGO_LINUX_HEADLESS` hazır tanımlıdır.)
- **Ayrık Kalıcılık (`dsh_home` + `dsh_magpie` + `dsh_sessions` + `dsh_attachments` + `dsh_workspace`):** DSH profili ve `$DSH_AGENTS_HOME` (`/home/node/.dsh/.agents`) `dsh_home` altında; Magpie motoru + hesap/arama ayarları `dsh_magpie` (`/home/node/.dsh/dsh-magpie-engine`), sohbet geçmişi `dsh_sessions` (`/home/node/.dsh/sessions`) ve sohbet ekleri `dsh_attachments` (`/home/node/.dsh/attachments`) volume'larında saklanır. Böylece yeni imaj sonrası `dsh_home` silinip temiz kurulsa bile Magpie hesapların, sohbet geçmişin ve `/workspace` dosyaların korunur. Paket yöneticisi/XDG önbellekleri `/tmp/.cache` altındadır; `dsh-ego-browser` (`ego-lite-linux`) state/data dizinleri Landlock uyumu için entrypoint tarafından `/workspace/.ego-real` altına otomatik symlink'lenir.

> [!TIP]
> **DSH `0.3.x`'ten mi güncelliyorsun?** Dolu bir `dsh_home` volume'ü imaj içine kurulu `/home/node/.dsh/profiles/web` eklentilerini gölgeler. DSH `0.4` uyumlu eklenti sürümlerini temiz biçimde almak için yalnızca `dsh_home` volume'ünü sıfırlaman yeterli (`dsh_magpie`, `dsh_sessions`, `dsh_attachments` ve `dsh_workspace` aynen korunur).

## Ekosistem (Ön-Kurulu Eklentiler)

Bu depo ekosistemin ana merkezidir. Tüm eklentiler `github:erkanguven/<repo>#<commit-sha>` üzerinden sabitlenerek kurulur:

| Eklenti | Tür | Upstream | Özet |
|---|---|---|---|
| [`erkanguven/dsh-urnetwork-proxy`](https://github.com/erkanguven/dsh-urnetwork-proxy) | **Özgün** | — | `v0.3.0` — URnetwork proxy paneli, canlı ülke değişimi, Rotate IP, bağlantı bazlı IPPure `Clean IP` ve ülke doğrulaması, sertleştirilmiş 2-strike `Auto-Heal`, kurulum bazlı istemci izolasyonu ve fail-closed köprü (`127.0.0.1:3089`). |
| [`erkanguven/dsh-web-search-magpie`](https://github.com/erkanguven/dsh-web-search-magpie) | **Özgün** | — | `v0.1.1` — Gömülü Magpie arama API'lerini duplicate araç oluşturmadan DSH'nin yerleşik `web_search` aracına bağlar. |
| [`erkanguven/dsh-better-sessions`](https://github.com/erkanguven/dsh-better-sessions) | **Özgün** | — | `v2.2.0` — Mobil-öncelikli `Günlük` oturum yöneticisi (sabitleme, etiket/not, native DSH `0.4` tam metin arama, iOS PWA paylaşım destekli native `.md` export, toplu arşiv/silme) ve native `deleteSession()` ile tekli ve toplu iki dokunuşta modalsız kalıcı silme. |
| [`erkanguven/DSH-better-sidebar`](https://github.com/erkanguven/DSH-better-sidebar) | **Yamalı Fork** | [`omdsh-dev/DSH-better-sidebar`](https://github.com/omdsh-dev/DSH-better-sidebar) | `v0.37.0` (DSH `0.4` + iOS PWA paylaşım indirme) + dosya/klasör boyutu, editör kopyala/indir, dokunmatik terminal yapıştır butonu ve mobil safe-area düzeltmeleri (`prebuilt` dalı). |
| [`erkanguven/dsh-magpie`](https://github.com/erkanguven/dsh-magpie) | **Yamalı Fork** | [`MuChen969/dsh-magpie-gui`](https://github.com/MuChen969/dsh-magpie-gui) | `v1.4.5` (`v1.0.7` tabanı) + Linux ARM64/x64 headless motor, devralınan PID yaşam kontrolü, reverse-proxy 403 ve eklenti iframe düzeltmeleri, tam katalog destekli akıllı mobil model-çip düzeni, sertleştirilmiş `host/model-sync.js` otomatik model eşitleme, resmi Ayarlar'da `Load models` butonu ve proxy pass-through. |
| [`erkanguven/dsh-web-password-auth`](https://github.com/erkanguven/dsh-web-password-auth) | **Minimal Fork** | [`Lstions/dsh-web-password-auth`](https://github.com/Lstions/dsh-web-password-auth) | `v0.9.0` + DSH `0.4` `engines.dsh` uyumu — Web UI şifreli giriş, kalıcı oturum ve isteğe bağlı TOTP. |
| [`erkanguven/dsh-ego-browser`](https://github.com/erkanguven/dsh-ego-browser) | **Upstream Fork** | [`omdsh-dev/dsh-ego-browser`](https://github.com/omdsh-dev/dsh-ego-browser) | `v0.18.0` — Agent tarayıcı eklentisi (headless Chromium + `residentExecutor: true` varsayılanı). |

## İmaj

```bash
docker pull ghcr.io/erkanguven/deepseek-harness:master
```

## Hızlı Başlangıç (Docker Compose / Portainer)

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
| `DSH_URNETWORK_API_KEY` | boş | İlk açılışta `dsh-urnetwork-proxy` için `urn_...` API anahtarını yazar (mevcut dosyayı ezmez, başlangıçta ortamdan temizlenir). |
| `DSH_URNETWORK_API_KEY_FILE` | boş | URnetwork API anahtarını secret dosyasından okur (`DSH_URNETWORK_API_KEY` boşsa). |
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
