# Status model reference

Sources: [reducer.ts](../../server/utils/reducer.ts) (transitions), [observer.ts](../../server/plugins/observer.ts)
(timers), [status.ts](../../app/utils/status.ts) (labels, icons, colours). Why it looks like this:
[ADR 0003](../explanation/decisions/0003-status-model-from-hook-signals.md).

## Session statuses

| Status | Group | Set by |
|---|---|---|
| `thinking` | working | prompt submitted; a dashboard reply delivered |
| `running_tool` | working | PreToolUse |
| `waiting_subagent` | working | Agent/Task tool started; turn ended while background subagents still work |
| `needs_approval` | attention | PermissionRequest; Notification `permission_prompt`; turn ended while a background subagent's approval still waits (a turn end or new prompt closes only approvals of agents no longer running) |
| `your_turn` | attention | Stop; SessionStart; Notification `idle_prompt`; interrupt; Stop from the dashboard |
| `failed` | attention | StopFailure (rate limit, server error, ...) |
| `unresponsive` | attention | timers below |
| `idle` | quiet | timers below; Dismiss |
| `ended` | quiet | SessionEnd |

## Subagent statuses

`working`, `needs_approval`, `completed`, `failed`, `stopped`.

The dashboard shows `working` as **Running** while a tool call is open and as **Thinking** otherwise
(`agentMeta()` in [status.ts](../../app/utils/status.ts)); the stored status stays `working`.

Two looks are not stored statuses either (`sessionMeta()`): **Pausing** (a Pause is under way) and **Rate limited** (Failed, with a
`rate_limit` reason). Filters, counts and History treat a rate-limited session as Failed.

## Timers

Run every 15 seconds. The 10 and 30 minute values come from Settings (`unresponsiveMinutes`, `idleMinutes`).

| Condition | New status |
|---|---|
| Subagent: no event for 10 min, no open tool, and its Agent/Task call returned (a call open for more than 2 h does not count) | subagent `stopped` (missed SubagentStop) |
| Tool call still open on a subagent that is `completed`, `failed` or `stopped` | the call is closed (no status change) |
| Waiting on subagent after the turn ended, no event for 10 min | `your_turn` |
| Thinking, no event for 10 min, no open tool of the main agent (a subagent's open tool does not count) | `unresponsive` |
| Waiting on subagent, no event for 10 min, no open tool | `unresponsive` |
| Any working status, no event for more than 2 h | `unresponsive` |
| Your turn for more than 30 min (not while a background shell or Monitor task runs, 6 h at most) | `idle` |
| Unresponsive or Failed for more than 12 h | `idle` |

## Other rules

- The board holds sessions with an event in the last 24 hours, plus every New Chat whose Claude Code is still running,
  however long it has been quiet (`liveSessionIds()` in [views.ts](../../server/utils/views.ts)). An idle one shows with
  "Show idle sessions", or always when pinned.
- A state tab or status filter applies to pinned sessions too. A line under the board says how many sessions it hides;
  its Show button, like switching on "Show idle sessions", clears the status filter and shows idle ones.
- "Waited for you" = time in Needs approval plus Your turn, capped at the idle threshold.
- Out-of-order events (for example drained from the spool) are applied but don't change status (the reducer's
  `stale` check).
- Every status has a label and an icon. Colour is never the only signal.
- Sessions whose folder is in the system temp folder are kept off the Live board, activity, notifications (browser
  and Windows) and Projects (`isBackgroundProject` in [views.ts](../../server/utils/views.ts)). History and Analytics
  keep them, but History and "sessions today" leave out a chat that was opened and closed with nothing asked (`USED_SESSION_SQL`).
- "Needs you" count: the page title starts with "(n) ", the number of sessions in Needs approval, Your turn, Failed or
  Unresponsive ([app.vue](../../app/app.vue)).
- Waiting time: Crew cards and list rows show how long a session in one of those four statuses has waited ("· 12m",
  "· 1h 5m"), counted from `statusSince`; nothing under a minute; bold and underlined from 10 minutes (`waitingFor()`
  in [format.ts](../../app/utils/format.ts)).
- Windows notifications ([alerts.ts](../../server/utils/alerts.ts)): a session that moves to Needs approval (or gets
  a new approval request while in it) or to Failed gets one; Your turn only with `alertYourTurn`. Unresponsive gets
  none. A reminder follows every `reminderMinutes` while the status lasts, at most 3. A session first seen after a
  server start gets no notification for its current status, only the reminders. Settings: [settings.md](settings.md).
