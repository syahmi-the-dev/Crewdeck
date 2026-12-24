# 0015. New Chat drives headless Claude Code over stream-JSON; the board still comes from hooks

- **Status:** Accepted
- **Date:** 2026-12-17
- **Sources:** 87cffe4, d43d270, e6cd80f; the earlier Desk MVP f87d7fb, 19759ce and its replacement 2bf0808; CLAUDE.md §4c; header comment of `server/utils/desk.ts`

## Context

The owner wanted to start Claude Code chats from the dashboard and talk to them there. The existing "reply from the
browser" ([ADR 0006](0006-reply-through-stop-hook-rewake.md)) can wake an idle session, but Claude Code marks that
text "not user input": slash commands don't run, approvals must be typed in Claude Code, and nothing can change the
model or interrupt at once. A chat the dashboard owns needs real user turns and a control channel.

Before this repo held a copy of Crewdeck, it held a Desk MVP (f87d7fb, 19759ce) that already ran `claude -p` in
stream-JSON mode, but built the whole board from the stream with its own engine and themes. On 2026-12-17 it was
replaced by a copy of Crewdeck (2bf0808), and New Chat was rebuilt on top of it. The sources record no written
comparison of terminal or SDK approaches; those options follow from what the code relies on.

## Options considered

1. **A terminal or pseudo-terminal (PTY) running interactive `claude`.** The full UI, but the dashboard would have to
   type keys and scrape screen output. Approvals, model switches and interrupt become fragile screen automation.
2. **The Claude Agent SDK in the server.** A clean API, but a second way of running Claude next to the user's Claude
   Code: its settings, skills, hooks and sign-in would have to be matched, and the result might not behave like the
   sessions the board already shows.
3. **The user's own `claude` CLI in headless stream-JSON mode, with the board built from the stream** (the MVP).
   Full control, but a second state engine next to Crewdeck's hook-driven one, and sessions started elsewhere
   would not show at all.
4. **The same headless stream-JSON mode, with the board still built from hooks** (`claude -p --input-format
   stream-json --output-format stream-json --permission-prompt-tool stdio`). Messages go in as real user turns;
   permission requests, interrupt, model, effort and mode travel as control messages on stdin/stdout. It is the same
   Claude Code, with the user's settings, skills and hooks, and its activity reaches the board like any other
   session's.

## Decision

Option 4, one process per chat, managed by `server/utils/desk.ts` (the "driver"). The driver does only what hooks
can't: create the session row at once, answer permission requests, interrupt, switch model, effort and mode, stream
live text, ask for context usage and `/btw` side questions. Everything else reaches the board the normal way, through
the hooks and the transcript, exactly as for any other session. The process gets `OBSERVER_DESK=1`, so the hook
reports it with source "Desk" and leaves its permission requests to the driver.

## Consequences

- One path for the board: Desk chats and ordinary sessions share the reducer, status model and conversation view.
  Only the gaps hooks leave are filled from the stream (an interrupted turn and a process that dies mid-turn fire no
  Stop hook, so the driver reports `turn.finished` itself).
- Approvals in a Desk chat can only be answered in the dashboard: there is no Claude Code window to answer in. They
  are always remote, still "once" only, never with `updatedPermissions` (as in
  [ADR 0005](0005-browser-approval-once-with-origin-guard.md)).
- Chats depend on the server process: they end with it. Sending to an ended chat resumes it with `--resume` under the
  same session id.
- The app must run where `claude` runs, which is why it moved to the host
  ([ADR 0013](0013-run-on-the-windows-host.md)).
- On Windows `claude` is a `.cmd` shim, so it is spawned through a shell. Every argument is validated first, the
  folder goes in as the process's working directory, not as text, and the whole process tree is ended with
  `taskkill /T /F`.
- The driver depends on Claude Code's stream-JSON control messages, which are less documented than hooks. A Claude
  Code update can change them; `scripts/desk.test.mjs` checks the path end to end.
