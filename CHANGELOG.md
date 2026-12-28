# Changelog

## v0.2.0 (2026-12-28)

- Upgraded core runtime to `@deepseek-ai/dsh@0.4.0-rc.1` (Node `24.24.0`, pinned `uv:0.14.0`).
- Updated all 7 preinstalled ecosystem plugins to DSH `0.4.0-rc.1` compatible releases (`DSH-better-sidebar` v0.37.0, `dsh-magpie` v1.3.0 / upstream v1.0.5, `dsh-session-wipe` v2.0.0, `dsh-urnetwork-proxy` v0.2.0, `dsh-web-search-magpie` v0.1.1, `dsh-web-password-auth` v0.9.0 + 0.4 compat, `dsh-ego-browser` v0.18.0).
- Added `DSH_AGENTS_HOME=/home/node/.dsh/.agents` for persistent shared agent configuration.
- Tightened `HEALTHCHECK` to accept only HTTP `200` / `401` (rejecting 5xx responses).
- Cleaned obsolete `patches/` lines from `.dockerignore`, removed brittle internal `workspace.json` schema assertion from CI, and changed GHCR pruning to delete only untagged package versions.

## v0.1.0 (2026-12-21)

- First public tagged release for `@deepseek-ai/dsh@0.3.0-rc.4` on `linux/arm64`.
- Single-source ecosystem with 7 preinstalled plugins pinned by commit SHA (`dsh-urnetwork-proxy`, `dsh-web-search-magpie`, `dsh-session-wipe`, `DSH-better-sidebar`, `dsh-magpie`, `dsh-web-password-auth`, `dsh-ego-browser`).
- Split persistent volumes (`dsh_home`, `dsh_magpie`, `dsh_sessions`, `dsh_attachments`, `dsh_workspace`) with automatic session re-grouping across clean profile reinstalls.
- Automated GHCR build, end-to-end smoke tests, and image pruning via GitHub Actions.
