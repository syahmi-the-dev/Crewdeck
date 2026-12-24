# 0003. Build the status model only from real hook signals

- **Status:** Accepted
- **Date:** 2026-12-08
- **Sources:** CLAUDE.md §2 and §5

## Context

The owner's first mock-up showed statuses such as Blocked and Paused, invented agent roles ("Reformatter"),
progress percentages and an agent-type donut. None of these can be measured from hooks.

## Options considered

1. **Keep the mock-up's statuses and estimate them.** Looks complete, but shows things that may be false.
2. **Derive every status from a hook event or a timer on hook events.** Shows only what is known.

## Decision

Option 2. Remove Blocked and Paused. Add Needs approval, Your turn and Unresponsive, which hooks do signal. An
"agent" is a Claude Code session or one of its subagents, and its type is the real subagent name. Progress is
"n of m tasks" from Claude's own task list, never a percentage. An attention queue ("Needs you") lists approvals,
then failures, then finished turns.

## Consequences

- No fake telemetry: no invented progress, and token counts show "as of".
- Missing events need timers (a subagent with no SubagentStop, a session with no event for 10 minutes). See
  [status-model.md](../../reference/status-model.md).
- Status owns colour, and every status also has a label and icon, so colour is never the only signal.
- Pause, resume and retry controls were removed: the runtime doesn't allow them.
