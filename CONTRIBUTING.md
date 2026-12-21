# Contributing

Contributions are welcome.

1. Open an issue describing the bug or proposed change before making large edits.
2. Fork the repository, create a branch from `master`, and keep commits focused and scoped.
3. Verify your changes locally before opening a pull request:
   ```bash
   node --check docker-entrypoint.mjs
   node --check urnetwork-bridge.mjs
   docker build -t deepseek-harness:local .
   ```
4. Keep all plugin references pinned to full 40-character commit SHAs in `Dockerfile`.
