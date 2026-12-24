# 0009. Read plan usage limits from the status line and a headless usage request

- **Status:** Accepted
- **Date:** 2026-12-14
- **Sources:** 5ee7719; CLAUDE.md §4 (plan usage limits)

## Context

On a subscription plan, cost matters less than the 5-hour and weekly usage limits. Limits are not in hook
payloads. Claude Code passes `rate_limits` (`five_hour`, `seven_day`) only to its **status line** command. Per-model
weekly windows (for example Fable's) are not there at all.

## Options considered

1. **Ask the model.** Costs tokens.
2. **Status line command** for the 5-hour and 7-day windows, plus a headless `claude -p` sending the `get_usage`
   control request for per-model windows. No model call.

## Decision

Option 2. The installer sets `statusLine` to `hook.mjs --status` only if the user has none (theirs is kept). After a
Stop, the hook starts `--limits` detached, at most once per 3 minutes; the navbar's Refresh asks for one through the
next hook event. Both post to `/api/limits`.

## Consequences

- Zero tokens.
- A user with their own status line gets no 5-hour/7-day reading (the installer says so).
- Whether the IDE extension runs the status line at all is not yet verified; `--limits` after Stop covers it either way.
- The cost estimate stays off by default; when on, it prices five token kinds per model family
  ([settings.md](../../reference/settings.md)).
