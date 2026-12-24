# 0007. Stop a session at its next tool call, as an install option

- **Status:** Accepted
- **Date:** 2026-12-10
- **Sources:** d5fcda2; CLAUDE.md §4 (PreToolUse)

## Context

The owner wanted a Stop button. Claude Code has no API to interrupt a running turn from outside. A synchronous
PreToolUse hook can, however, answer `{"continue": false}`, which ends the turn.

## Options considered

1. **Always run PreToolUse synchronously.** Stop works everywhere, but every tool call in every session waits for
   Node to start and the server to answer.
2. **Make it opt-in at install time** (`--stop`). Only users who want Stop pay the cost.

## Decision

Option 2. With `--stop`, PreToolUse runs `hook.mjs --gate` (timeout 10 s, fetch timeout 1 s, always exit 0). When
Stop was pressed (`POST /api/sessions/:id/stop`, origin-guarded), every agent of the session stops at its next tool
call until the turn ends or a new prompt comes. Undo is possible until it takes effect.

## Consequences

- Measured cost: about 75 ms per tool call; about 190 ms when the dashboard is down (the tool still runs).
- Text Claude is already writing still finishes: Stop takes effect only at a tool call.
- (Removed with the Antigravity adapter.) For Antigravity agents (hook v8+), the hook denied every tool call until the turn ended.
- Not yet seen stopping a live Claude Code turn; verified with the real hook against a throwaway server.
  (Update 2026-12-18: verified on a live hook-driven turn by `scripts/stopPause.test.mjs`; Stop ended the turn after
  1 of 8 Read calls. The decision is unchanged.)
