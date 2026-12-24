# 0018. Desk chats follow Claude Code's own defaults and labels

- **Status:** Accepted
- **Date:** 2026-12-17 (permission mode); 2026-12-18 (model, effort, Chrome)
- **Sources:** 8d6235f, 30ee814, 0092855, 442a012, c3f9240; CLAUDE.md §4c

## Context

New Chat lets the owner pick a folder, model, effort and permission mode. The first version filled these in itself:
it forced "Ask before acting" unless changed, showed bare model names ("opus"), and showed no effort when none was
chosen. A Desk chat then behaved differently from the same folder opened in Claude Code, and the labels guessed at
what Claude would really run. That goes against the project's rule of no invented telemetry.

## Options considered

1. **The dashboard's own defaults and a hard-coded model list.** Simple, but overrides the user's settings and goes
   stale with every Claude Code release.
2. **Ask Claude Code.** Read the same settings files it reads, and use its own answers to the `initialize`,
   `get_settings` and `get_context_usage` control requests.

## Decision

Option 2. The permission mode starts at "Claude Code default", resolved from `permissions.defaultMode` in the user's
and the folder's settings files. Model names and versions come from `initialize`'s model list; the default effort and
the effort a chat really runs at come from `get_settings`; the context gauge uses `get_context_usage`. A Desk chat gets
`--chrome` when Claude in Chrome is enabled by default, because headless `claude -p` ignores that setting on its own.
When Claude Code has not answered yet, the dashboard shows plain names, not a guess.

## Consequences

- A Desk chat starts like the same folder would in Claude Code. Mode, model and effort are passed on the command line
  only when the user picked them.
- Labels follow Claude Code updates without code changes, but depend on control messages that can change.
- Before any chat runs, the dashboard asks a short probe process (hooks off, no model call) once and caches the
  answer. One copy serves all folders, though a folder's settings could give other per-model efforts; this is a known
  shortcut in `server/utils/desk.ts`.
