# Hook events reference

Sources: [claude-code adapter](../../server/adapters/claude-code/index.ts), [chat.ts](../../server/adapters/claude-code/chat.ts),
[transcript.ts](../../server/adapters/claude-code/transcript.ts), [types.ts](../../server/adapters/types.ts),
[adapters/index.ts](../../server/adapters/index.ts), [reducer.ts](../../server/utils/reducer.ts),
[desk.ts](../../server/utils/desk.ts). Claude Code's hook documentation: https://code.claude.com/docs/en/hooks

Claude Code's raw hook payload is turned into a `NormalisedEvent` by the adapter. The reducer only sees the
normalised kind. The adapter registry holds one adapter, `claude-code`; `adapterFor()` returns it for every runtime
value.

## Claude Code (runtime `claude-code`)

Every payload carries `session_id`, `cwd`, `transcript_path` and `permission_mode`. Events fired inside a subagent
also carry `agent_id` and `agent_type`.

| Hook | Normalised kind | Hook entry | Effect on the dashboard |
|---|---|---|---|
| SessionStart | `session.started` | async | Creates the session and its project (from `cwd`). Status Your turn. `source=compact` ends "Compacting": Your turn after `/compact`, the running turn after an automatic one; clears the failure reason. |
| PostToolUse (background) | `tool.finished` with `tool.bgTask` | async | A Bash/PowerShell result with `backgroundTaskId` (`run_in_background`, or moved to the background after its timeout) or a Monitor result with `taskId` (+ `timeoutMs` unless `persistent`) adds a `bg_tasks` row. It ends on its task-notification, `TaskStop` with that `task_id`, the Monitor timeout, SessionEnd, or a New Chat process ending. While one runs, Your turn shows "Waiting on background task: <label> · <time>" and doesn't turn Idle (6 h at most). |
| UserPromptSubmit | `prompt.submitted` | async | Status Thinking. Stores the masked prompt (500 chars) and a `messages` row (4000 chars). `<task-notification>` and `<agent-message>` prompts are marked `automated` and only get a one-line feed entry; a task-notification with a final `<status>` (or a Monitor's "expired" event) ends that background task (`endedTask()` → `bgTaskEnded`). `stripInjected()` removes host blocks (`<browser_instruction>`, `<system-reminder>`, `<ide_opened_file>`, `<ide_selection>`) and the dashboard's own skill note (`skillMentions`). `extractAttachments()` turns `@"…\uploads\<folder>\<name>"` mentions and a sent-files path list (`splitSentFiles()`) into `attachments`. |
| PreToolUse | `tool.started` | async, or sync `--gate` (10 s) when installed with `--stop` | Opens a tool call. Status Running tool, or Waiting on subagent for the Agent/Task tool. With `--gate`, the reply says `stop` when Stop was pressed, or carries a `pause` instruction once per agent when Pause was pressed. |
| PostToolUse | `tool.finished` | async | Closes the tool call. Records files changed (Write/Edit), tasks (TodoWrite/TaskUpdate, Claude Desktop's plan), resolves approvals (a New Chat's approval only when its own call ends: calls run in parallel). `is_interrupt` sets Your turn "Interrupted". |
| PostToolUseFailure | `tool.failed` | async | Same as PostToolUse, with the error. |
| PermissionRequest | `approval.requested` | **sync**, timeout 3660 s | Approval row, status Needs approval. With browser approval on, the hook waits for the dashboard's decision. AskUserQuestion also arrives here. In a Desk chat the hook sends nothing (the driver reports it, below); the reducer drops a hook copy while the chat's process is alive. |
| Notification | `notice` | async | `permission_prompt` sets Needs approval; `idle_prompt`, `agent_needs_input` and elicitation set Your turn. |
| SubagentStart | `agent.spawned` | async | Child agent row; description taken from the pending Agent/Task call. Empty `agent_type` (internal agent) is ignored. |
| SubagentStop | `agent.finished` | async | Child Completed; keeps its last message; reads its transcript for tokens. |
| TaskCreated / TaskCompleted | `task.created` / `task.completed` | async | Task list for "n of m tasks". |
| Stop | `turn.finished` | async, plus `--wake` (asyncRewake, 3660 s) | Status Your turn (or Waiting on subagent while background subagents run). Turns +1. Stores `last_assistant_message` as a `messages` row. Reads tokens and the session title. `--wake` delivers a dashboard reply. |
| StopFailure | `turn.failed` | async | Status Failed with the error (`rate_limit`, `server_error`, ...). |
| PreCompact | `compact` | async | Thinking with `status_detail` "Compacting" (`trigger` auto) or "Compacting (/compact)" (manual), shown as "Compacting the conversation"; an `idle_prompt` meanwhile changes nothing. A subagent's own only logs. |
| SessionEnd | `session.ended` | async | Status Ended with the reason. |

Status line (not a hook): `hook.mjs --status` receives `rate_limits` from Claude Code after each reply and posts them
to `/api/limits`, where they are merged into the stored reading (an idle session's may be old). See [hook-and-installer.md](hook-and-installer.md).

### Subagents without SubagentStart/Stop

Some subagents (web-fetch, ones that end through `SubagentHandback`) fire neither event. The main agent's Agent
`PostToolUse` carries `tool_response.agentId` and a `status` other than `async_launched`; the adapter turns that into
`tool.spawn.agentId/finished` and the reducer completes the subagent. A 10-minute timer is the last safety net.

A subagent the main agent stops with `TaskStop` fires no SubagentStop either. The successful `TaskStop` `PostToolUse`
carries `tool_input.task_id`, which is the agent id; the adapter sets `tool.stopAgentId` and the reducer marks that
subagent Stopped and closes its open tool calls. A `task_id` of a background shell matches no agent and changes nothing.

## Runs a chat starts itself

A New Chat that runs `claude -p` in its shell passes `OBSERVER_DESK` on, so that run's hooks say source `Desk` too. It is a
session of its own, not a subagent: Claude Code names no parent (it sets `CLAUDE_CODE_SESSION_ID` anew; measured, 2.1.358).
Crewdeck makes the row of its own chats before their first hook, so a `Desk` session without a row gets source `Nested`
("Started by a chat"; not when the first event is SessionStart `clear`). It is stored like any other and counts in History
and Analytics, but stays off Live, Live activity and notifications, and a project with only such runs off Projects.
Continued in Crewdeck, it becomes a New Chat (`isOurs()` in desk.ts). A `claude -p` started from an IDE or terminal session
can't be told from one the user started, so it stays on Live.

## Events from the Desk driver

A chat started by New Chat runs `claude -p` with `OBSERVER_DESK=1`. Its hooks report as usual with source `Desk`. The
driver in [desk.ts](../../server/utils/desk.ts) adds the events hooks can't send, through the same reducer.

| Driver sees | Normalised kind | `rawKind` | Effect |
|---|---|---|---|
| New Chat started | `session.started` | `desk.start` | Creates the session row at once, source `Desk`, with model and permission mode. |
| `can_use_tool` control request on stdout | `approval.requested` | `can_use_tool` | `desk: true`, `decisionId` = the stdio request id; agent taken from the tool call's PreToolUse row. The approval keeps the call's id (`approvals.tool_use_id`), so another call ending in parallel leaves it open. Always answered from the browser; waits as long as the process runs. |
| `result` line after an interrupt | `turn.finished` | `interrupt` | An interrupted turn fires no Stop hook. Status Your turn "Interrupted". Also 2 s after an interrupt that brought no `result` line (no turn was running). |
| `status` line with `compact_result: "failed"` (`/compact` stopped or failed) | `compact` | `desk.compact` | `reason: 'failed'`, 1 s later, so the PreCompact hook of a quick failure comes first: ends "Compacting". No hook tells; an IDE or terminal session stays until the next prompt or the 10-minute timer. |
| `result` line with `is_error` (API error), and no hook reported the end within 3 s | `turn.failed` | `desk.result` | Status Failed with `api_error` and the text, e.g. `prompt_too_long: Prompt is too long`. |
| Process ends before its first output line (Claude Code missing or busy: retried after 5, 15, 30, 60, 120 s first), or Close while waiting to retry | `prompt.submitted` per unsent message, then `turn.failed` | `desk.unsent`, `desk.start` | Prompts kept in the conversation; Failed "Claude Code did not start: <reason>" (stored, alerts). Sending again starts the chat with `--session-id`. |
| Process exit during a working status, or a working Desk session at server start (`settleOrphanDesks()`) | `turn.finished` | `desk.ended` | Subagents Stopped, open tools closed, Your turn "Chat process ended mid-turn · send a message to resume". |

## Adapter read helpers

Optional members of `RuntimeAdapter` ([types.ts](../../server/adapters/types.ts)) that read or word things on demand,
outside the hook flow.

| Member | Source | Used by | Does |
|---|---|---|---|
| `readUsage` | [transcript.ts](../../server/adapters/claude-code/transcript.ts) | transcript reads after Stop, SubagentStop, PostToolUse and the 30 s sweep | Token usage per assistant message, the AI title, effort. |
| `readSkills` | [transcript.ts](../../server/adapters/claude-code/transcript.ts) | `GET /api/sessions/:id/skills`, reply rewriting | Skills from the transcript's `skill_listing` lines. |
| `readChat` | [chat.ts](../../server/adapters/claude-code/chat.ts) | `GET /api/sessions/:id` (`chat`) | Claude's thinking, text, tool calls with a short result, built-in command output and `compact_boundary` markers, oldest first. Incremental per file (first read: last 16 MB), up to 600 items cached, masked, never stored. Read results carry only a line count; Write/Edit inputs only sizes; their change comes as a masked diff from `toolUseResult.structuredPatch` (up to 300 lines). |
| `skillPrompt` | [index.ts](../../server/adapters/claude-code/index.ts) | `GET /api/replies/next` | Rewrites `/name args` at the start of a reply part as a request to call the Skill tool. |
| `skillMentions` | [index.ts](../../server/adapters/claude-code/index.ts) | Desk `send`, reply rewriting | Appends a note asking Claude to call the Skill tool for a known skill named mid-message. `stripInjected()` removes that note again. |

## Not covered

Ordinary Claude Desktop chats fire no hooks and keep no local transcript. Only the Desktop **Code** tab reports
(seen 2026-12-23). Other LLMs' agents (Antigravity's own built-in agents included) are not covered.
