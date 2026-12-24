# 0023. New Chats run on a separate chat host, so the server can restart without ending them

- **Status:** Accepted
- **Date:** 2026-12-19
- **Sources:** owner's request, conversation of 2026-12-19; `scripts/deskHost.mjs`,
  `server/utils/deskHost.ts`, `server/utils/desk.ts` (`restoreDesks`, `spawnOnHost`), `server/utils/restart.ts`,
  `scripts/desk.mjs`, `app/components/ServerRestart.vue`; `scripts/deskHost.test.mjs`

## Context

New Chat ([ADR 0015](0015-new-chat-drives-headless-claude-code.md)) started each chat's `claude` process as a child of
the web server and kept its stdin and stdout pipes there. Any server restart, even for a one-line UI fix, ended every
New Chat, including ones in the middle of a turn. Sessions started elsewhere (terminal, IDE) were never affected:
they only report through hooks, and the hook spools events while the server is down.

A second problem made restarts risky: `npx nuxt build` into `.output` while the server runs fails on the locked
better-sqlite3 binary after deleting most of the folder (seen 2026-12-19).

## Options considered

1. **Keep one process; document "don't restart while chats run".** Nothing to build, but every UI change still waits
   for all chats to be idle.
2. **A separate chat host process** that owns the `claude` processes and their pipes; the server drives them over a
   local API and picks them up again after a restart.
3. **Detach the `claude` processes** from the server and reconnect through named pipes or files. Windows has no simple
   way to hand a running process's stdio to a new parent; more fragile than option 2.
4. **A dev server for UI work** (`npm run dev` on another port). Helps while developing the UI, does nothing for
   deploying a fix to the running app.

## Decision

Option 2, plus a safe restart.

- `scripts/deskHost.mjs` is a small plain-Node process that the launcher starts before the server. It spawns
  `claude` (only Claude Code: `claude.exe` or the `claude` command), writes to its stdin, ends and kills it, and sends
  every output line, stderr chunk and exit to the server as one NDJSON stream. It listens on `127.0.0.1` only, with a
  random token the launcher gives to both processes. It knows nothing about the database.
- While no server listens, the host keeps the events (not live-text deltas) and sends them first when a server
  connects. For a server that starts later it remembers Claude's `system init` line, its answer to `initialize`
  (commands and models) and the permission requests not yet answered.
- In the server, `HostChild` (server/utils/deskHost.ts) looks like a child process to the driver, so `desk.ts` keeps
  its logic. At start, `restoreDesks()` lists the host's chats, builds the driver state for the running ones from what
  the host remembered and the session row, asks Claude again for settings and context, and only then settles chats
  that really ended. Stopping the server leaves the chats running.
- Without the launcher's `OBSERVER_DESK_HOST` (a bare server, the tests) the driver starts `claude` itself, as before.
- **Rebuild and restart** (Settings → General): the server builds into `.output-next` while it keeps running
  (`OBSERVER_BUILD_DIR`, read by nuxt.config.ts), then exits with code 75. The launcher swaps `.output-next` in (the
  old build goes back if the swap fails) and starts the server again, about 2 s offline. The page reloads when the
  server answers again. A failed build leaves the running app as it was and shows the build output.

## Consequences

- A UI or server fix no longer interrupts New Chats. Verified 2026-12-19 (`scripts/deskHost.test.mjs`): a chat
  answered, the server was killed and started again, the same process was picked up and answered again, and an
  approval asked before a restart was answered after it. The launcher's rebuild-and-restart was run on a copy of the
  repository with a running chat, which was picked up after the swap.
- A change to `scripts/deskHost.mjs` itself still needs a full restart (close the window, run `start.cmd`).
- Closing the dashboard window still ends every New Chat: the launcher stops the host, and the host stops its chats.
  The host also stops itself if the launcher disappears.
- What the server held only in memory is lost on a restart: `/btw` answers and a start that was waiting to retry
  ([ADR 0022](0022-desk-start-finds-claude-and-retries.md)).
- Two processes and a small protocol to keep in step.
