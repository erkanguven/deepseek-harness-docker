# Changelog

## v0.1.0 (2026-12-21)

- First public tagged release for `@deepseek-ai/dsh@0.3.0-rc.4` on `linux/arm64`.
- Single-source ecosystem with 7 preinstalled plugins pinned by commit SHA (`dsh-urnetwork-proxy`, `dsh-web-search-magpie`, `dsh-session-wipe`, `DSH-better-sidebar`, `dsh-magpie`, `dsh-web-password-auth`, `dsh-ego-browser`).
- Split persistent volumes (`dsh_home`, `dsh_magpie`, `dsh_sessions`, `dsh_attachments`, `dsh_workspace`) with automatic session re-grouping across clean profile reinstalls.
- Automated GHCR build, end-to-end smoke tests, and image pruning via GitHub Actions.
