# 0013. Run on the Windows host, not in Docker

- **Status:** Accepted
- **Date:** 2026-12-17
- **Sources:** f5b09c7, 87cffe4; CLAUDE.md §1 and §2 (owner's decisions: "Docker dropped: the app starts `claude` itself")

## Context

[ADR 0002](0002-one-nuxt-app-in-docker-with-sqlite.md) put the one Nuxt app in a Docker container. That worked while
Crewdeck only watched: the hook ran on the host and posted events in, and transcripts were mounted read-only.

New Chat ([ADR 0015](0015-new-chat-drives-headless-claude-code.md)) changes that. The server now has to start
`claude` itself, in the user's project folder, with the user's own Claude Code sign-in, settings and skills. It also
opens a Windows folder dialog and, for the code panel, reads and saves files anywhere on the machine. None of that is
reachable from inside a Linux container without mounting most of the host into it.

## Options considered

1. **Keep Docker, mount more.** Mount the home folder and every project folder, install Claude Code in the image and
   sign it in there. A second Claude Code install with its own settings, paths that differ from the host's, and no
   way to show a Windows dialog.
2. **Keep the board in Docker, add a small host helper that starts `claude`.** Two processes to install and keep in
   step, and a second local API to protect.
3. **Run the one app on the host with Node.** One process; `claude`, the folders, the transcripts and the dialogs are
   all where the app is.

## Decision

Option 3. The server runs with Node on the Windows host (`node .output/server/index.mjs`, started by `start.cmd`),
bound to `127.0.0.1:4317`. The rest of ADR 0002 still holds: one Nuxt app with Nitro inside, one SQLite file, no login.

## Consequences

- Dockerfile, compose file and setup script are gone. The SQLite file lives in a local data folder
  (`OBSERVER_DATA_DIR`), not a volume.
- Transcript and attachment paths from hook payloads are read as they are. No path mapping is needed.
- The server listens on `127.0.0.1` itself; before, Docker's port binding did that. This must stay true.
- Nothing restarts the server after a reboot the way `restart: unless-stopped` did. `start.cmd` and the shortcuts the
  installer adds start it in its own app window; closing that window stops the server and every chat it started. The
  hook spools events while it is down.
- `start.cmd` rebuilds when the source is newer than the build (61c023d), since there is no image build any more.
- The older Docker version still exists as a separate repo and uses the same port: only one can run at a time.
