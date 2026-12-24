# 0008. Hide sessions that run in the system temp folder from the live board

- **Status:** Accepted
- **Date:** 2026-12-09 (hidden); 2026-12-10 (cause found)
- **Sources:** 2e93121

## Context

Sessions running `claude` (Haiku, prompt "Reply") in `%TEMP%\claude-limits-*` kept appearing and sat in "Your turn".
Ten were seen in one day. The string `claude-limits` is inside Claude Code's own `claude.exe`: these are Claude
Code's usage-limit probes.

## Options considered

1. **Drop their events at ingest.** Loses real token usage.
2. **Hide them from live views only.** The board stays clean; History and Analytics stay correct.

## Decision

Option 2. `isBackgroundProject()` in `views.ts` keeps sessions whose folder is in the system temp folder off the live
board, Needs you, Live activity, notifications and Projects. History and Analytics still include them.

## Consequences

- Crewdeck's own `--limits` helper runs in `%TEMP%/the-observer-limits` for the same reason.
- `replay --check` covers this rule.
