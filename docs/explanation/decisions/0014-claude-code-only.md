# 0014. Watch Claude Code only; remove the Antigravity agents adapter

- **Status:** Accepted
- **Date:** 2026-12-17
- **Sources:** f5b09c7; CLAUDE.md §1, §2 and §8

## Context

[ADR 0004](0004-runtime-adapter-boundary.md) kept runtime-specific code behind an adapter boundary, and a second
runtime, Antigravity's own agents (agy CLI, IDE, desktop), was added on 2026-12-12. It brought a second hook branch,
a hooks file in `~/.gemini`, a queue-only reply path (`/api/replies/take`), per-runtime logos and special cases such
as a PreToolUse output that would deny every tool. Its IDE and desktop agents were never seen live.

Crewdeck adds New Chat, which starts and drives Claude Code. That work is Claude Code specific through and
through.

## Options considered

1. **Keep both runtimes.** Every new feature would have to ask "and for Antigravity?", with half the answers "can't".
2. **Claude Code only, keep the adapter folder as the one place that knows Claude Code's payloads.** Less code to
   keep alive; the reducer, store, API and UI still work on normalised events.
3. **Claude Code only, and fold the adapter into the reducer.** Removes a layer, but spreads payload parsing again.

## Decision

Option 2. The Antigravity adapter, its hook branch, its gemini hooks entry, its reply route and its logos were
removed. `server/adapters/claude-code/` stays the one place that parses Claude Code's payloads and transcripts.
Claude Code running inside the Antigravity IDE is still covered: its source label still says "Antigravity".

## Consequences

- The installer removes the old `~/.gemini` hooks entry it once wrote.
- The `RuntimeAdapter` interface and `runtime` field remain, now with one implementation. Adding a runtime again is
  possible but would need the work [ADR 0004](0004-runtime-adapter-boundary.md) describes.
- Antigravity's built-in agents are no longer shown at all.
