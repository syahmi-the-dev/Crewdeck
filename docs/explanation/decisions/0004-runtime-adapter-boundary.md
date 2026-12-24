# 0004. Keep runtime-specific code behind an adapter boundary

- **Status:** Superseded by [0014](0014-claude-code-only.md)
- **Date:** 2026-12-08 (boundary); 2026-12-12 (second runtime proved it)
- **Sources:** CLAUDE.md §2 and §8, 59277a8, d5fcda2

## Context

The first version watched only Claude Code. The owner wanted to keep the door open for other agent runtimes, and
later added Antigravity's own agents (agy CLI, IDE, desktop), whose hooks have different names, payloads and
transcript formats.

## Options considered

1. **Branch on the runtime in the reducer and views.** Quick for one more runtime; the core fills with special cases.
2. **One adapter per runtime that outputs a shared `NormalisedEvent`.** The reducer, store, API and UI stay the same.

## Decision

Option 2. Each runtime has `server/adapters/<runtime>/index.ts` implementing `RuntimeAdapter`: `ingest(raw)`,
optional `readUsage()`, and honest `capabilities`. The hook tags each payload with `_observer.runtime`.

## Consequences

- Antigravity was added as a second adapter (d5fcda2). It needed one new normalised kind, `step` (a new model call
  closes tool calls that never got a result), which the reducer handles without knowing the runtime.
- A runtime that lacks a hook simply never produces that event: Antigravity has no approval hooks, so its sessions
  never show Needs approval. Each adapter declares its `capabilities` honestly, but today nothing outside the
  adapters reads them.
- Each session showed its runtime's logo (removed with the second runtime).
