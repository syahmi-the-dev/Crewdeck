# 0002. One Nuxt 4 app in Docker, with one SQLite file

- **Status:** Superseded by [0013](0013-run-on-the-windows-host.md)
- **Date:** 2026-12-08
- **Sources:** CLAUDE.md §2 (owner's decisions), 59277a8

## Context

Crewdeck has one user on one Windows machine. It needs an API for the hook, a live stream, and pages. It must
keep running between reboots without care.

## Options considered

1. **Separate backend and frontend, with a database server.** More processes to install and keep alive for one user.
2. **Desktop app (Electron or tray).** Harder to build and update; browser notifications already cover alerts.
3. **One Nuxt 4 app (Nitro backend inside) in Docker, SQLite in a volume.** One container, one port, one data file.

## Decision

Option 3. Pages are a single-page app (`ssr: false`) with Nuxt UI. The port is bound to `127.0.0.1`. No login:
only the hook needs a token, to stop other local programs posting fake events.

## Consequences

- `docker compose up -d --build` is the whole deployment; `restart: unless-stopped` brings it back with Docker Desktop.
- The hook runs on the host, outside Docker, so it can be called by Claude Code directly. It spools events when the
  container is down.
- Transcripts are mounted read-only. Docker on Windows forwards no file-change events, so they are polled.
- better-sqlite3 must be installed with `--ignore-scripts` (prebuilt binary, no compiler in the image).
