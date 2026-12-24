# 0017. "Remove from the list" hides a project; its sessions and history stay

- **Status:** Accepted
- **Date:** 2026-12-18
- **Sources:** a8f200e; CLAUDE.md §4c; `server/api/projects/hide.post.ts`, `ensureProject()` in `server/utils/reducer.ts`

## Context

Projects collect every folder a Claude Code session ever worked in, including one-off and test folders. With Add
project and New Chat, the Projects page became a place to start work from, so the owner wanted to clear rows off it.

A project's sessions carry its token usage, approvals and history. Analytics and History sum over them.

## Options considered

1. **Delete the project and its sessions.** A clean list, but tokens and history vanish from History and Analytics,
   and there is no undo.
2. **Delete the project row only.** The next hook event from that folder would create it again, and sessions would
   point at a missing project.
3. **Hide the project.** Set `projects.hidden_at`; the list skips hidden rows; nothing else changes.

## Decision

Option 3. Remove from the list sets `hidden_at` and offers Undo in a toast. Any newer activity in that folder (a
session, or adding it again) clears `hidden_at`, so the project comes back by itself. The button is off while a
session works there, since it would come straight back.

## Consequences

- History and Analytics stay correct; nothing is lost and no data is deleted.
- "Remove" does not mean "forget": a folder a session keeps working in can't be kept off the list.
- Retention still deletes old events and messages as before; hiding doesn't change it.
