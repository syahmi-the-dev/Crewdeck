# Implementation notes

How each feature is built, area by area: what each hook event does to the dashboard, how New Chat drives Claude Code,
alerts and triage, the status timers, and what each file in the repository does. For why it is built this way, read
[architecture](../explanation/architecture.md) and the [decision records](../explanation/decisions/README.md).

This text was the detail part of [CLAUDE.md](../../CLAUDE.md) until 2026-12-22. It moved here so agents load it only
when they work on that area. The section numbers are the ones CLAUDE.md used, so an older reference such as
"CLAUDE.md §4c" finds the same text here. §1–§3 and §7–§10 (rules and gotchas) are still in CLAUDE.md.

## 2. Changes made to the owner's original UI requirements


- An "agent" = a Claude Code session or one of its subagents. Agent type = the real subagent
  name (Explore, Plan, general-purpose, custom agents), not invented roles like "Reformatter".
- Status model rebuilt from real hook signals (§5). Removed *Blocked* and *Paused* (no hook can
  detect them). Added *Needs approval*, *Your turn*, *Unresponsive*.
- Progress is real: "n of m tasks" from Claude's own task list, never estimated percentages.
- An **attention queue** ("Needs you") is the centrepiece: approvals first, then failures, then
  finished turns.
- Controls limited to what the runtime allows. Pause/resume/retry removed. Stop and remote
  approve are later phases.
- "Add Agent" tile and the agent-type donut from the mock-up removed (observer, not launcher;
  decorative). Cards are neutral; only status carries colour.

## 4. Hook events → what the dashboard does

All events carry `session_id`, `cwd`, `transcript_path`, `permission_mode`; events inside a
subagent also carry `agent_id` + `agent_type`. Reference: https://code.claude.com/docs/en/hooks

| Hook | Normalised kind | Effect |
|---|---|---|
| SessionStart | session.started | create session + project (from `cwd`); status Your turn; `source=compact` ends "Compacting" |
| UserPromptSubmit | prompt.submitted | status Thinking; store masked prompt (500 chars). `<task-notification>` / `<agent-message>` prompts are runtime-delivered: adapter sets `automated`, feed gets a one-line summary, `last_prompt` is kept. Non-automated prompts, dashboard replies (`via='observer'`) and each Stop's `last_assistant_message` also go to the `messages` table (masked, retention-deleted) → the panel's Conversation view. Files attached in Claude Code (`@"…\.claude\uploads\<folder>\<name>"`) become `[Video]`-style placeholders in the text plus `messages.attachments` (refs `uploads/<folder>/<name>`), shown by `AttachmentList.vue` via `/api/files/<ref>` |
| PreToolUse | tool.started | open tool_call; status Running / Waiting on subagent (Agent/Task tool). Installed with `--stop` (remembered in `config.json`; `--no-stop` undoes) this entry is synchronous, `hook.mjs --gate` (timeout 10 s): `_observer.gate` → `sessions.stop_gate`, and when Stop was pressed (`/api/sessions/:id/stop`, `requireDashboardOrigin`; DELETE = Undo) the ingest reply says `stop` and the hook prints `{"continue": false}`. Every agent of the session stops at its next tool call (`stopAtTool()`: call closed, subagent Stopped, main → Your turn "Stopped from Crewdeck") until the turn ends or a new prompt comes. Measured: ~75 ms per tool call; dashboard down → ~190 ms, tool runs. Text Claude is writing still finishes. **Pause** is the soft form (hook v11+, same `--gate` entry; navbar "Pause all", `/api/sessions/:id/pause`, `requireDashboardOrigin`; DELETE = Undo): `sessions.pause_requested` is set, and each agent's next tool call gets `{ pause: <text> }` from the ingest (`pauseAtTool()`, once per agent via `agents.pause_told`); the hook prints it as `hookSpecificOutput.additionalContext`, so the tool still runs and the agent reads "finish the step, report, end your turn" next to its result (subagents: "return now with a report"). The flag ends with the turn or a new prompt. `stop_gate` is 2 when the hook can do this. Shown on the session's status line (`sessionPhase()`): "Pause requested · waiting for its next tool call" (`pause: requested`), "Told to pause · wrapping up" (`told`, main agent has it), then Your turn "Paused from Crewdeck". While it lasts the session wears the violet Pausing look (`sessionMeta()` / `isPausing()` in `app/utils/status.ts`: pill "Pause requested" → "Pausing", Crew ring and card outline); when the main agent gets the instruction, a "Pause the work…" line (`via='observer'`) goes into the conversation and Live activity. Verified on a live turn 2026-12-18 (`scripts/stopPause.test.mjs`: real `claude -p` Haiku, the installed hook pointed at a throwaway server with `OBSERVER_URL`): Stop and Pause each ended the turn after 1 of 8 Read calls, statuses "Stopped from Crewdeck" / "Paused from Crewdeck" (then Ended: `-p` exits when its one turn ends). |
| PostToolUse / PostToolUseFailure | tool.finished / tool.failed | close tool_call; files_changed (Write/Edit; and for Bash/PowerShell each previewable path the command or its stdout names that changed during the call: adapter `mentionedFiles` → reducer `scriptFiles`; and files changed since the user's last message in folders the user's messages name: `recordPromptFolders`, also at Stop, which catches background commands; 3 levels, not drives, home or temp); TodoWrite/TaskUpdate → tasks, and Claude Desktop's plan tool `mcp__ccd_turn__update_plan` (`{items}` sets the list, `{advance: true}` finishes the current step and starts the next, `{done: [3, 4], start: 5}` names them, from 1); resolve approvals (`resolveToolApprovals()`: a New Chat's only when its own call ends); `is_interrupt` → Your turn "Interrupted" |
| PermissionRequest | approval.requested | approval row; status Needs approval. The one **synchronous** hook entry (timeout 3660 s): the hook tags every request (`_observer.decisionId`; the payload has no `tool_use_id`) and the server decides whether it waits: with Settings → Approve from the browser on, the ingest reply gives `waitMs` (1 hour for Antigravity-IDE/Desktop sessions when "wait until answered" is on, else `remoteApprovalSeconds`; Terminal and unknown sources stay short), and the hook polls `/api/approvals/decision` until the dashboard decides, the prompt is answered in Claude Code (`gone`) or time runs out; then prints `hookSpecificOutput.decision` or nothing. "Allow" needs the hash of the whole input, which waits in memory (`utils/approvalInput.ts`, ADR 0035). AskUserQuestion also arrives here: the browser sends `answers` ({question: "label, label"}), the hook (v3+) returns them as `updatedInput: {...original tool_input, answers}`; older hooks are never offered questions |
| Notification | notice | `permission_prompt` → Needs approval; `idle_prompt` → Your turn; `agent_needs_input`/elicitation → Your turn |
| SubagentStart | agent.spawned | child agent; description linked from the pending Agent/Task tool call; empty `agent_type` = internal agent, ignored |
| SubagentStop | agent.finished | child Completed; keeps `last_assistant_message`; reads its transcript. Some subagents (web-fetch, ending through `SubagentHandback`) fire no SubagentStart/Stop: the main agent's Agent PostToolUse `tool_response` (`agentId`, `status` ≠ `async_launched`) completes them instead. A subagent stopped with `TaskStop` fires none either: the successful TaskStop PostToolUse (`tool_input.task_id` = agent id → `tool.stopAgentId`) marks it Stopped and closes its open tool calls |
| TaskCreated / TaskCompleted | task.created / task.completed | task list for "n of m" |
| PostToolUse (background task) | tool.finished + `bgTask` | `bg_tasks` row (Bash/PowerShell `backgroundTaskId`, Monitor `taskId` + timeout); ended by its `<task-notification>` (`endedTask()`), TaskStop, the Monitor timeout, SessionEnd or `desk.ended`. `SessionView.backgroundTasks` → `sessionPhase()` "Waiting on background task: <label> · <time>" on Your turn; the Idle timer skips such sessions (6 h cap). Seen 2026-12-22: a New Chat whose turn ended with a watcher armed looked finished. |
| Stop | turn.finished | status Your turn (Waiting on subagent while background subagents still work; the last SubagentStop then sets Your turn); turns+1; read tokens. A second Stop entry, `hook.mjs --wake` with `asyncRewake: true` (Settings → Reply from the browser, experiment, off by default): registers at `/api/replies/wait` (waitMs 0 when off), polls `/api/replies/next` every 2 s for up to 1 hour; a reply typed in the session panel (`/api/sessions/:id/reply`, `requireDashboardOrigin`) is written to stderr and the hook exits 2, which wakes the idle session. No UserPromptSubmit fires for that, so `deliverReply()` sets Thinking + `last_prompt` itself. A new prompt, SessionEnd or a newer waiter ends the hook's wait. Claude Code marks the delivered text as a background notification "not user input" and tells the model not to treat it as approval: a dashboard reply works for questions and new tasks, but a Claude agent will ask for approvals to be typed in Claude Code itself (seen 2026-12-12). Mid-turn replies queue in `reply_text` (appended) and the next Stop hook delivers them; `DELETE /api/sessions/:id/reply` cancels. `reply_until` stays set after a wait as the marker that the session has the `--wake` entry (queue mode needs it); `replyMode()` in views.ts decides now/queue/none. A reply can carry files: `POST /api/attachments` writes each (≤ 25 MB) to `~/.the-observer/replies/<id>/` (`sessions.reply_files`); Claude Code does not expand `@file` in a hook message, so `/api/replies/next` appends their host paths and Claude opens them with Read (images, PDFs, text; not video). Retention deletes the folders. `/` in the reply box lists the session's skills (`/api/sessions/:id/skills`, from the transcript's `skill_listing` lines via adapter `readSkills`); a hook message can't run a slash command, so `/api/replies/next` rewrites each `/name args` part for a known skill with adapter `skillPrompt` ("call the Skill tool…"), and the conversation keeps what was typed |
| StopFailure | turn.failed | status Failed with `error` (rate_limit, server_error, …) |
| PreCompact | compact | Thinking, detail "Compacting" until SessionStart `source=compact` (PostCompact is not hooked); a failed one: [hook events](hook-events.md) |
| SessionEnd | session.ended | status Ended with `reason`. It can get lost while Claude Code exits (2.1.358), so a New Chat closed in Crewdeck is set to Ended by the driver 2 s after its process is gone (`wire()` in desk.ts) |

Token usage is NOT in hook payloads. It is read from transcript `.jsonl` files (assistant
lines with `message.usage`), deduplicated by `message.id`. `usage.cache_write_1h` keeps the 1-hour part of the cache writes
(`cache_creation.ephemeral_1h_input_tokens`; Claude Code writes to the 1-hour cache) so the optional cost estimate prices
5-minute and 1-hour writes apart; Settings holds five prices per model family (defaults: newest model's API list price). The same pass picks up Claude Code's
`{"type":"ai-title","aiTitle":…}` lines → `sessions.title` (shown as the card headline), and each assistant line's
top-level `effort` → `usage.effort` (a subagent's newest model + effort show next to its type, e.g. "Opus 5.5 High"). Subagent transcripts live at
`<session transcript dir>/<session_id>/subagents/agent-<agent_id>.jsonl`.

Plan usage limits are not in hooks either. Claude Code passes `rate_limits` (`five_hour` / `seven_day`: `used_percentage`,
`resets_at` epoch s) to its **status line** after each reply. The installer sets `statusLine` to `hook.mjs --status` when the
user has none (theirs is kept; `--uninstall` removes ours). It prints "5h 63% · 7d 91%" and POSTs to `/api/limits` (hook token)
→ `settings` row `limits` → navbar `UsageLimits.vue`. The status line has no per-model windows (Fable's weekly limit):
`hook.mjs --limits` asks a headless `claude -p --input-format stream-json` for them with the control request `get_usage`
(`skip_behaviors`; reads the claude.ai usage endpoint like `/usage`, no model call, ~3 s) and posts `models` too. The
regular hook starts it detached after a Stop (stamp file `limits-at`: once per 3 min), or at once when the ingest reply
says `refreshLimits` (navbar Refresh → `/api/limits/refresh`, `requireDashboardOrigin`, handed to the next Claude Code
hook event). It runs in `%TEMP%/the-observer-limits` so `ingestRaw()` knows its SessionStart/End and drops them (before 2026-12-25 each run was an empty row in History). Zero tokens.
A status line repeats its own session's last reply, so an idle terminal can send an old reading: `mergeStatusLimits()` keeps
the stored window when the new one is lower or from an earlier window. Only a `--limits` reading (has `models`) replaces it, and
its windows (`exact`) stand until they end: a free limit reset lowers the % inside the same window, so an idle terminal's old
reading can also be higher than the real one (seen 2026-12-24: 77% against 8.9%). The navbar loads
the stored reading again every 60 s (local, no tokens).

**Sessions open before the start.** Hooks report a session only when something happens in it. So 2 s after the server
starts (after the spool), `server/utils/openSessions.ts` runs `claude agents --json` once for every Claude Code
configuration folder whose `settings.json` has the hook (`~/.claude*`, `CLAUDE_CONFIG_DIR`) and adds the sessions it does
not know: busy → Thinking, else Your turn, or Idle when the transcript was last written longer ago than the Idle setting.
A session the hooks already reported is left as it is. No event is made up, and no tokens are used.

## 4c. New Chat (Desk chats)

The navbar's **New chat** (`NewChatButton.vue`, Ctrl+Shift+O) starts Claude Code from the dashboard: folder, first
message, model, effort, permission mode. **Attach** (or paste, or drag onto the dialog; `useFileDrop()`, also on the conversation of the session panel; a file dropped elsewhere is ignored, `onStrayDrop` in layouts/default.vue): up to 10 files of 25 MB, uploaded on Start (`mergeFiles` /
`uploadFiles` in app/utils/attachments.ts, shared with the reply box; `withAttachedFiles()` in server/utils/files.ts adds their paths); a file alone is enough. **Templates** (browser-local, `observer:chat-templates`): Save as template keeps folder, model, effort, mode
and message under a name; a chip fills them in again. **Own git worktree** (checkbox; folder must be in a git repo, else 400): `claude --worktree chat-<id8>` →
Claude Code makes `<repo root>/.claude/worktrees/chat-<id8>` on branch `worktree-chat-<id8>` and works there; the row starts
with that path as `sessions.cwd` (a resume runs there), `projectRoot()` groups any `.claude/worktrees/<x>` under the repo's
project, and the panel header shows the branch. The worktree stays after the chat (Claude Code locks it). Verified 2026-12-20. The mode starts at "Claude Code default (…)" (`settings`): `settingsMode()` in desk.ts
reads `permissions.defaultMode` from ~/.claude/settings.json, then the folder's .claude/settings(.local).json (later wins),
and passes it as `--permission-mode` (label from `GET /api/desk/default-mode?cwd=`). **Choose…** opens the Windows folder dialog on the host (`/api/folders/pick` →
`server/utils/folders.ts`, PowerShell + IFileOpenDialog, one at a time). A folder that isn't a project yet first gets the
"Allow Claude Code to work in this folder?" popup (`FolderAccessDialog.vue`, `useFolderAccess()`); Allow adds it through
`POST /api/projects` (`addProject()` in reducer.ts; title optional). Projects → **Add project** uses the same picker and popup. Each project row has **New chat** (opens New Chat with that folder: `useNewChat()`, a `useState` NewChatButton.vue watches) and **Remove from the list** (`/api/projects/hide`, toast with Undo; only `projects.hidden_at`, sessions and history stay; `ensureProject()` clears it on any newer activity there; off while a session works there). `server/utils/desk.ts` runs `claude -p --input-format stream-json
--output-format stream-json --permission-prompt-tool stdio --session-id <uuid>` per chat (env `OBSERVER_DESK=1`; plus `--chrome` when /chrome's "Enabled by default" is on, `claudeInChromeDefaultEnabled` in ~/.claude.json, which `claude -p` ignores by itself: `chromeByDefault()`, also for the `/` probe; `/chrome` itself is interactive-only and never listed), so
typed messages are real user turns (slash commands and skills work as typed). Everything else reaches the board the
normal way, through the hooks and the transcript; the driver only adds what hooks can't do:

| Driver does | How |
|---|---|
| Create the row at once | `session.started` with source `Desk` (the hook sees `OBSERVER_DESK` and reports `Desk` too) |
| Approvals | `can_use_tool` control request → `approval.requested` with `desk: true` (always remote, request id = stdio id); `/api/approvals/:id/decide` (with the input's hash, ADR 0035) → `decideDesk()` writes the `control_response`. The approval row keeps the call's `tool_use_id`: Claude runs calls in parallel, and only that call's end closes it (before 2026-12-24 any call's end did, and the question vanished while Claude still waited); `restoreDesks()` opens again a request Claude still waits for that was closed without a decision. The hook skips PermissionRequest in Desk chats and the reducer drops a hook copy while the chat is alive |
| Message during a turn | `sendDesk()` → a `user` line with our own `uuid`; Claude Code queues it and takes it in after the current tool call (`command_lifecycle` lines: `queued`, `started`, `completed` with that uuid). A foreground subagent is one long tool call, so messages waited until it ended (seen 2026-12-23: three messages, up to 3 min, delivered only by Stop). Now, while one of our messages is `queued`, `toBackground()` sends control `background_tasks` `{tool_use_id}` (Ctrl+B in the terminal) for each open Agent/Task call of the main agent, and for one that starts while the message waits (`task_started`; asked earlier it answers `backgrounded: false`). The subagent goes on and reports when done. Long shell commands are left in the foreground: messages wait for those, unless the user presses Send now. Don't use `interrupt` with `send_now: true`: in `-p` it ended the subagent (measured, 2.1.357) |
| Send now on a waiting message | `POST /api/desk/:id/send-now` → `sendNowDesk()`: control `background_tasks {tool_use_id}` for the main agent's open Bash/PowerShell calls, and for one that starts while `Driven.sendNow` is on (until nothing waits). Measured on 2.1.358 with a 25 s command: read after 0.2 s (waiting: 23 s), the command goes on and Claude reports it later. `interrupt` with `send_now: true` is as quick but kills the command, or the subagent, and drops the task: not used. Only while a shell command is open (`canSendNow`); other steps end by themselves. Not for IDE and terminal sessions |
| Edit / Delete a waiting message | `DELETE /api/desk/:id/queued?key=<uuid>` → `takeBackDesk()`: control `cancel_async_message {message_uuid}` → `{cancelled}` (measured, 2.1.358: a `command_lifecycle` line `cancelled` comes just before the answer, so the chat host forgets the message too; other waiting messages stay queued; `cancelled: false` once Claude has taken it in → 409). The answer carries the text as typed, not the panel's masked and cut copy; Edit puts it in the box above what is there, and fetches its files back as drafts. The queued reply of an IDE or terminal session has the same buttons (copy, pencil and trash icons, in New Chat below the "Waiting" line; Copy takes the text as the panel shows it, masked and cut; named by tooltip and `aria-label`) (`DELETE /api/sessions/:id/reply`) |
| Stop | `/api/sessions/:id/stop` → `interruptDesk()` (control `interrupt`, like Esc). An interrupted turn fires no Stop hook: the stream's `result` line → `turn.finished` (`rawKind: 'interrupt'`) → Your turn "Interrupted". With no turn running Claude answers the interrupt but sends no `result` (measured, 2.1.358): 2 s after the answer the chat goes to Your turn all the same, so Stop always frees a chat whose turn end was missed |
| Turn ends with an API error | Normally the StopFailure hook → Failed. When Claude Code refuses the message itself (context full and auto-compact off: "Prompt is too long"), it fires neither Stop nor StopFailure (measured, 2.1.358; `CLAUDE_CODE_BLOCKING_LIMIT_OVERRIDE=20000` reproduces it without filling a context). The `result` line (`is_error`, `subtype: "success"`, `api_error`) is then the only sign: `failTurn()` waits 3 s for the hook, then `turn.failed` (`rawKind: 'desk.result'`), unless a new turn began (`system init`). The prompt's own hook can come after the refusal. IDE and terminal sessions have no such line: they stay Thinking until Unresponsive |
| Model / effort / mode | `/api/desk/:id/settings` → control `set_model` / `apply_flag_settings {settings:{effortLevel}}` / `set_permission_mode`; applied when Claude confirms (`/model x`, `/effort x` typed in the box do the same). The model menus (`ModelMenu.vue` in the panel: number keys pick, Effort and More models submenus) show the version ("Opus 5.5", "Default (Opus 5.5)"): `initialize`'s `models` list (the `overflow` ones marked `older`, shown under "More models") → `GET /api/desk/models` (`deskModels()`, probes once if no chat has answered yet) → `useDeskModels()`; bare names until it answers. Effort: control `get_settings` (after `initialize`, in the probe too, and after each model switch) → `applied.effort` is what the chat really runs at, shown in the panel's model menu when none was chosen (`Driven.applied`; model and effort are kept in `sessions.desk_model` / `desk_effort` (`keepChoice()`), so a resume after Crewdeck was closed uses them (`keptChoice()`; older chats: what the last turn ran at) even when a default changed; `--effort` on resume still only from an explicit choice). New Chat's "Default effort (High)" per model: `applied` for the default model, else `modelSettings[<model id>].effortLevel` or `effortLevel` from the same answer; a model with no setting shows plain "Default effort" |
| Ultracode | Claude Code's switch beside the effort (it plans the work and runs many agents). Control `apply_flag_settings {settings:{ultracode:true}}`, for the running process only: `spawnDesk()` sends it right after `initialize`, before the first message, and `sessions.desk_ultracode` keeps it for a resume. `get_settings` → `applied.ultracodeAvailable` (may it be offered), `ultracodeRequested` (wanted, also on a model without it, where it is off until you switch back). Measured on 2.1.358 (2026-12-25): **`effortLevel` sent alone turns it off**, so `setDesk()` sends both; Haiku 4.5, Opus 4.6 and Sonnet 4.6 don't have it, which are also the models without `xhigh` (`hasUltra()`, for the New chat window, where no chat runs yet). `/effort ultracode [on\|off]` typed in the box does the same. Settings are read again after every turn, since the Claude app can change them (Remote Control). Never on by default, and not remembered by the New chat window (only in a template) |
| Commands | control `initialize` at start → `commands` (built-ins + skills, `descriptionEnding` marks skills) → `/api/sessions/:id/skills` (a closed chat: `probeCommands()` in its folder, as a message starts it again). New Chat's own picker: `/api/desk/commands?cwd=` (`probeCommands()`: short `claude` with `disableAllHooks`, no model call, cached 10 min) |
| Live text | `--include-partial-messages --thinking-display summarized`: `stream_event` deltas → `desk.live` (throttled 250 ms); each finished message bumps `desk.seq`, so the panel reloads the transcript-based chat |
| Context gauge | control `get_context_usage {detail:'summary'}` after `initialize` and each `result` → `SessionView.context` (`exact`; `parts` = its `categories` with token counts and how many files, tools or skills, drawn as the segmented bar and list in `ContextGauge.vue`); `compactAt` = (`autoWindowAhead` or `maxTokens`) − the `autocompact_buffer` category (2.1.351: 400k − 33k = 367k, matching every auto compaction seen). Saved as settings row `context_window` for other sessions, whose `used` is the newest main-agent usage row (input + cache + output). `ContextGauge.vue` on the panel's status line: % toward auto-compact, amber ≥ 70, red ≥ 90; "Compact now" (Desk, idle) sends `/compact`. The transcript's `compact_boundary` lines show in the chat as "✻ Conversation compacted" |
| Skills mid-message | the `/` picker opens at the caret after a space; mid-message it lists skills only. Claude Code runs a slash command only at the start, so `sendDesk()` and `withSkills()` append adapter `skillMentions` ("call the Skill tool…") for a known skill named later; `stripInjected()` hides that note in the conversation |
| /btw | `/btw question` in the box (or picked from `/`) → `POST /api/desk/:id/btw` → control `side_question {question, history}` (the last 5 answers): Claude answers from the chat's context in ~1–2 s without tools and without stopping the turn; a turn ending first cancels it (`side_question_cancelled`). Not written to the transcript, so `Driven.btw` keeps the last 10 in memory (masked) → `desk.btw` → a dashed box above the reply box; `DELETE ?btw=<id>` dismisses |
| Messages | `/api/desk/:id/send` (attachments as host paths for Read, like replies). That "Attached files (open them with the Read tool):" path list comes back in the prompt hook; `splitSentFiles()` (server/utils/files.ts, used by adapter `extractAttachments` and, for older rows, `buildChat`) turns it into `replies/…` attachments, so the conversation shows the files, not paths. A message sent mid-turn is taken at Claude's next step (`queue-operation` `absorbed_mid_turn`, then UserPromptSubmit) and sits there in the chat; until then the panel shows it greyed: `Driven.queued` (uuid → text, `waits` once Claude says `queued`) goes out as `desk.queued`, so several messages and a closed and reopened panel are fine, and the chat host keeps the same list (`queued` in `/chats`) for a server restart. One just taken stays until the reloaded conversation has it (`taken`, at most 8 s). Sessions in the temp folder get no live updates, so check this in a normal folder |
| Stop one subagent | Stop on a working subagent's row (session panel) → `POST /api/desk/:id/stop-task {taskId}` → `stopDeskTask()`: control `stop_task` (task id = agent id), then `markAgentStopped()` (reducer, shared with TaskStop). The turn goes on. A turn end or new prompt leaves a still-running background subagent's approval open (`endTurnApprovals()`; the session stays Needs approval), and `recomputeWorking()` after an answer goes back to Waiting on subagent / Your turn when the turn already ended |
| File paths | `FILE_RULE` in `--append-system-prompt`: Claude writes full paths in backticks, because those are links to the code panel. A bare name still opens when `/api/code/find` finds it |
| Own instructions | `newChatInstructions` (Settings → General) goes at the end of `--append-system-prompt`. Claude Code keeps the system prompt a conversation began with: resumed with another `--append-system-prompt`, it still answered from the first one (Haiku, 2026-12-27). So a change here, or to `FILE_RULE`, reaches new chats only |
| Next-step card | `nextStepArgs()`: `--mcp-config <data>/new-chat-mcp.json` (stdio server `scripts/nextStepMcp.mjs`, `alwaysLoad`) + `--allowedTools mcp__observer__next_step` + one sentence in `--append-system-prompt`. The tool only answers "shown"; the card is drawn from the transcript (`isNextStep()` in format.ts). Left out when the script is not there. ADR 0027 |
| Remote Control | like `/remote-control` in Claude Code, on the same session: message box + menu (`DeskRemote.vue`) or typing `/remote-control` / `/rc` → `POST /api/desk/:id/remote {enabled}` → `remoteDesk()`: control `remote_control {enabled}` (the IDE extension sends the same; found in its extension.js 2026-12-20) → `session_url` (claude.ai/code/session_…) in `Driven.link` / `desk.remote`; the chat host keeps it (`link` in `/chats`) across server restarts. **Lost connection:** Claude Code reports it with `{type:'system', subtype:'bridge_state', state, bridge_epoch, failure_kind?}`; `afterBridgeState()` (`shared/remoteLink.ts`, used by the server and the chat host) turns it into `desk.remoteLost`: `dropped` (`failed`), `elsewhere` (`failed` + `ended_elsewhere`: ended or taken over in the Claude app or another program), `policy` (`policy_disabled`). A line with an older `bridge_epoch` is ignored. After `dropped` Crewdeck turns it on again once after 20 s, at most every 10 minutes (`setLink()`); otherwise the popover's Reconnect button does. After `elsewhere` and `policy` it does not, and `desk_remote` becomes 0. A plain network outage is not reported: with the internet cut for 2.5 and for 16 minutes (2.1.358, Haiku, 2026-12-25) Claude Code sent no `bridge_state`, kept trying by itself and answered with the same link afterwards, so the badge stays "on" meanwhile. A real `failed` or `policy_disabled` line has not been seen yet; their shapes come from the IDE extension's code and are tested with a stand-in (`scripts/remoteControl.test.mjs`) The chat is then also in the Claude app; a permission answered there makes Claude Code send `control_cancel_request` → `approvalAnsweredElsewhere()` (outcome `elsewhere`). Ends with the process; `sessions.desk_remote` remembers it was on, so a resumed chat turns it on again after `initialize` (verified 2026-12-20, Haiku); `moveRemote()` hands it to the new id after Rewind (a new process, so a new link) and `/clear` (same process, same link; measured 2026-12-25). Verified 2026-12-20 on a Haiku chat (link returned, off again) |
| Rewind | like Esc Esc / `/rewind`: a **Rewind** link on your messages (Desk chat, not while working) → `DeskRewind.vue` → `POST /api/desk/:id/rewind {ts, dryRun | files, conversation}` → `rewindDesk()`. The message's transcript line is found by time (± 2 min) and first words (`findUserLine`). Files: control `rewind_files {user_message_id, dry_run}`, which works only when the process runs with env `CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING=true` (every Desk chat since 2026-12-20; also after a resume); Write/Edit/NotebookEdit changes only, new files are removed. Conversation: a fork `--resume <old> --resume-session-at <parentUuid> --fork-session --session-id <new>` (`forks` map); the kept `messages` rows are copied, the old chat ends (reason `rewind`), `movedTo` makes the panel follow and the message goes back into the reply box. An ended chat is resumed for it. Verified 2026-12-20 (Haiku: a.txt back to one, b.txt gone, the fork remembered only message 1) |
| /rename, Rename | `/rename x` typed in a chat → Claude Code's `session_title_changed` line → `renameSession()` (`sessions.title_custom` = 1, so later `ai-title`s don't replace it). Any session's transcript `custom-title` line is read too (terminal/IDE `/rename`). The panel title: double-click or ⋯ → Rename → `POST /api/sessions/:id/rename` → `renameDesk()` (+ control `rename_session` for a running chat, so Claude Code writes it as well) |
| /clear | headless `/clear` keeps the process and goes on under a **new session id** (`conversation_reset`, then lines with the new `session_id`): `followClear()` re-keys `Driven`, starts the new row (source Desk), ends the old one (reason `clear`), `movedTo` old → new; `desk.movedTo` makes the panel follow. `restoreDesks()` takes the id from the host's newest init line. Verified 2026-12-20 |
| /resume | headless `/resume` does nothing, so the reply box opens `DeskResume.vue` (sessions of the folder; `/resume words` searches) → `POST /api/desk/continue {target, from}` → `continueDesk()`: closes `from`, `claude --resume target` in its folder. Any source; a terminal/IDE session still open (working, Your turn, Failed) is refused (409). Also ⋯ → **Continue in New Chat** for Ended/Idle/Unresponsive sessions. Verified 2026-12-20 (Haiku: the resumed chat remembered its first answer) |
| Badges | by the reply box, like the IDE's: **Remote Control** (click → its popover) and **Chrome** when Claude in Chrome is connected (`Driven.chrome`, from `mcp_status` after `initialize`, each `result` and each MCP popover load; it connects after the init line). Remote Control also shows as a phone icon on the session's Crew, List and Graph card (`RemoteBadge.vue`, from `desk.remote`: New Chats only). Amber with an unplugged sign, in both places, when the connection is lost (`desk.remoteLost`) |
| MCP servers | message box + menu or typing `/mcp` (headless `/mcp` prints only a count) (`DeskMcp.vue`; laid out like `/mcp`: filter, groups by scope with counts, status pills) → `GET/POST /api/desk/:id/mcp` → `ask()` (a control request awaited for its answer) with `mcp_status` / `mcp_toggle {serverName, enabled}` / `mcp_reconnect {serverName}`. On/off is saved by Claude Code for the folder (`~/.claude.json` `disabledMcpServers`, like `/mcp`), not per chat |
| Start fails | `claudeExe()` finds `claude.exe` (`CLAUDE_BIN`, PATH, npm's `node_modules/@anthropic-ai/claude-code/bin`, `~/.local/bin`) and starts it by its full path, never through a shell (cmd.exe would run a `claude.cmd` in the project folder); nothing found = the default install path, which fails with ENOENT; `probeClaude()` too. A process that ends before its first stdout line with a missing/busy error (`is not recognized`, ENOENT, EBUSY, EPERM, EACCES, UNKNOWN; an npm update removes Claude Code for minutes, seen 2026-12-19) retries after 5/15/30/60/120 s with its unsent messages (`desk.error` "Retrying in N s…"). Other early failures, the last retry or Close during the wait → `failStart()`: `prompt.submitted` per unsent message + `turn.failed` "Claude Code did not start: …" (Failed, stored, alerts). `resumeDesk()` uses `--session-id` when the chat never started (no `transcript_path`). ADR 0022 |
| Chat host | Under the launcher (`OBSERVER_DESK_HOST` + `OBSERVER_DESK_HOST_TOKEN` set) `spawnOnHost()` starts the process on the chat host (`scripts/deskHost.mjs`): `HostChild` (`server/utils/deskHost.ts`) stands in for the child process (writes queued in order; host NDJSON `/events` → stdout/stderr/exit). The host keeps events while no server listens (not `stream_event` deltas) and remembers `system init`, the `initialize` answer and open `can_use_tool` lines; `restoreDesks()` at server start rebuilds `Driven` from them + the session row, asks settings/context again, then `settleOrphanDesks()`. `shutdownDesk()` leaves host chats running. A killed launcher ends both: the host looks for its process every 5 s, the server's channel to it closes (`disconnect`, server/plugins/observer.ts). A bare server (tests) spawns locally as before. Settings → General → **Rebuild and restart** (`ServerRestart.vue`, `/api/server/restart`, `server/utils/restart.ts`, only under the launcher: `OBSERVER_LAUNCHER`): `npx nuxt build` with `OBSERVER_BUILD_DIR=.output-next` (nuxt.config.ts), then exit 75 → launcher swaps `.output-next` in (old one back on failure) and restarts the server (~2 s); the page reloads. ADR 0023 |
| End | `/api/desk/:id/close` (stdin closed, killed after 3 s); all chats end with the server (with the chat host: when the launcher stops, i.e. the window closes). A process that ends mid-turn (killed, crashed, server restart) fires no Stop hook: its exit, and `settleOrphanDesks()` at server start, send `turn.finished` with `rawKind: 'desk.ended'` → subagents Stopped, open tools closed, Your turn "Chat process ended mid-turn · send a message to resume" |

`SessionView.desk` (`deskView()`: alive, model, effort, mode, error, live, seq) switches the panel's reply box to send turns and
shows the mode and model menus under it; Esc in the box, or the round button while the box is empty, interrupts. A chat whose process ended (Close, server restart) keeps
its reply box ("sending resumes it"): `sendDesk()` starts `claude -p … --resume <id>` (same session id, model and mode
from the session row) and sends the message; right after Close it waits for the old process to exit first. On Windows `claude` is a `.cmd` shim:
its `claude.exe` is started directly (ADR 0022), args validated; ended with `taskkill /T /F`.

The **message box** (`SessionInspector.vue`) follows Claude Desktop ([ADR 0026](../explanation/decisions/0026-chat-laid-out-like-claude-desktop.md)): a
+ menu (files Ctrl+U, a folder's path, commands or skills, MCP, permission mode, Remote Control), the text, one round Send/Stop
button; below it folder and mode, model with effort, context gauge. A + entry that opens something else runs after the
menu has closed (`afterPlus`, `onCloseAutoFocus`): the closing menu gives the focus back, which would close it again. Sessions
in the system temp folder get no live updates (`publishSession`), so don't put a test chat for the UI there.

**Tips** (`utils/chatTips.ts`, Settings → General → Tips, `observer:tips`): one command worth knowing in the line above the message box, a new one
every 40 s, in an order of its own per chat; a click puts it in an empty box. Every `command` there must work when typed in a New Chat (checked
against `/api/desk/commands` on 2026-12-25); other sessions get only the tips without a command, because a reply can't run one.

**Code in the conversation**: `Markdown.vue` colours a block whose language it knows (`utils/codeColors.ts`: the code panel's languages, loaded on first
use; `.tok-…` colours in main.css) and lays JSON out again (`utils/jsonText.ts`, on the text itself, so long numbers and escapes don't change; Copy
copies the laid-out text). The same for a tool result that is JSON as a whole, and for ``` blocks in your own messages (`ChatLine.vue`).

The panel's **conversation** (every session, not only Desk) looks like Claude Desktop, or like the Claude Code terminal with
Settings → General → Chat look off (`ChatLine.vue`): your messages from the `messages` table, then Claude's thinking, text, tool calls with a short result (`⎿`) and built-in command output, read
by adapter `readChat` (`server/adapters/claude-code/chat.ts`, incremental per transcript, masked, never stored; Read
results send only a line count, Write/Edit inputs only sizes; their change comes as a masked diff from `toolUseResult.structuredPatch`,
`DiffView.vue`, dropped by the API when Settings → Data → Show code changes (`showDiffs`) is off, and such an edit stays out of
the folded tool group). Pictures in tool results (a render Claude read, a screenshot) are small thumbnails beside the tool
group's title, a click enlarges (`ToolGroup.vue` → `AttachmentList` `small`): `result.images` counts them, `GET /api/sessions/:id/image`
reads one from its transcript line (byte position kept in the reader's cache), so an overwritten file still shows as Claude saw it.
Claude Desktop's plan is drawn as a checklist like TodoWrite. Its "next step" box (tool `mcp__ccd_turn__wrap_up {recap, ask, actions: [{label}]}`,
called before the closing message), and the same from a New Chat's own `next_step` tool, is a card at the end of the conversation (`NextStepCard.vue`) until you answer or Claude works again; a button
(Ctrl+Enter in an empty reply box: the first) sends its label as your message where the session takes replies from here. IDE and terminal sessions have neither tool.
Under each final reply, while the mouse or focus is on it (`ChatActions.vue`): copy; **Fork** (`POST /api/desk/:id/fork {at}` → `forkDesk()`: a New Chat
with `--resume <id> --resume-session-at <uuid of the reply's transcript line> --fork-session`, any source, the session itself unchanged; shares `openFork()`
with Rewind); **Pin as chapter** (`useChapters`, localStorage `observer:chapters`; the menu `ChatChapters.vue` at the conversation's top right is a few dashes
that open into titles on hover or focus); **Read aloud** (`useReadAloud`: speechSynthesis, only voices installed on the computer, since online ones send the
text away); **Ask beside the chat** (running New Chats: `/btw About "…":` in the reply box). Thinking text exists only where Claude Code shares a
summary (Desk chats); elsewhere it is a bare "∴ Thought" marker (only the newest is kept on screen).
Code blocks in Claude's text (`Markdown.vue`) are a bordered box with the language, **Wrap** (toggles that block between
scrolling sideways and wrapping) and **Copy** (the block's exact text to the clipboard, "Copied" for 1.5 s).
```mermaid blocks in Claude's text render as diagrams (`Markdown.vue`: flowchart, sequence, gantt, pie, xychart bar/line,
sankey, mindmap, …); `mermaid` is imported only when a block appears, `securityLevel: 'strict'`, theme follows light/dark;
a block that doesn't parse (still streaming, or broken) stays as code.

## 4d. Alerts, triage, jump to session

- **Windows alerts** (`server/utils/alerts.ts`): the server shows Windows toasts itself (PowerShell + WinRT under
  PowerShell's app id, one process at a time, XML passed in an env var), so they work with no dashboard tab open.
  `alertOnChange()` runs from `publishSession()` (background/temp projects skipped): Needs approval (sticky
  `scenario="reminder"`, also on a new approval id), Failed, and Your turn only with `alertYourTurn`. First sight of a
  session (server start) is not news. `remindWaiting()` (plugin timer, 15 s) re-alerts a session still waiting every
  `reminderMinutes` (0 = off), at most 3 times. A toast opens the dashboard (`?session=`). Settings → Alerts:
  `windowsAlerts` (default on), (browser notifications stay silent while `serverAlertsShown()` says Windows shows these, or the window is in front; the test button answers 409 when Windows hides PowerShell's) `alertYourTurn`, `reminderMinutes` (10), `usageWarnPercent` (90: `limitsReached()` compares each stored reading with the one before, `warnLimits()` shows it), test button (`POST /api/alerts/test`,
  `requireDashboardOrigin`). Browser notifications (`live.client.ts`) are separate and would duplicate them.
- **Waiting count/time**: `app.vue` prefixes the title with "(n) " (Needs approval, Your turn, Failed, Unresponsive);
  `waitingFor()` (format.ts) adds "· 12m" to the Crew pill and list row, bold + underlined from 10 min.
- **Keyboard triage** (`useTriage.ts`, `TriageHelp.vue`): on Live (Crew and List), j/k through the attention
  queue, Enter/o open, r reply, a/d approve once/deny (same rules as ApprovalButtons: `a` opens a request that is more than its line), ? help, Esc clear. Ignored
  while typing, in dialogs/menus and while the slide-over is open. Highlight: `highlightId` (Crew) / `highlighted` (row).
- **Jump to session** (`server/utils/open.ts`, `POST /api/sessions/:id/open` `{target}`, `requireDashboardOrigin`):
  `ide` opens the folder in an IDE from `IDE_LAUNCHERS`: the session's own (`sessions.source`) first, then the first that is
  installed (Antigravity IDE, VS Code, Cursor; the last two since 2026-12-25, not tried on a PC that has them), `terminal` a Windows Terminal tab there (cmd fallback), `resume` `claude --resume`
  in a terminal, only for Ended sessions (409: an open session would get a second client). Folder and id validated.
  Testing it opens real windows: don't call `ide`/`terminal` from tests (the replay sample folders may exist).
- Crew circles: solid status-colour fill (`SESSION_FILL` in CrewView.vue, owner's request 2026-12-18; since 2026-12-23 subagents too, with the border in another shade, `SESSION_RING`), not the
  pale pill tint.

## 5. Status model

Session: `thinking`, `running_tool`, `waiting_subagent` (working) · `needs_approval`,
`your_turn`, `failed`, `unresponsive` (attention queue) · `idle`, `ended`.
Subagent: `working`, `needs_approval`, `completed`, `failed`, `stopped`.

Timers (server/plugins/observer.ts, every 15 s; thresholds in Settings):
a subagent with no event for 10 min, no open tool and its Agent/Task call returned → Stopped (missed SubagentStop;
a call open > 2 h no longer counts); tool calls left open by a finished subagent are closed;
Waiting on subagent after the turn ended (background subagents) with no event for 10 min → Your turn;
working with no event for 10 min and no open tool → Unresponsive (Thinking: only the main agent's own tool counts,
so a dead subagent's open call can't hold the session); any working status with no event for 2 h → Unresponsive;
Your turn > 30 min → Idle; Unresponsive/Failed > 12 h → Idle (sooner: Dismiss on the row or in the ⋯ menu, or Hide on a Crew card, which is the same call and is offered for every status but Needs approval, Idle and Ended).
"Waited for you" = time in Needs approval + Your turn (capped at the idle threshold).
Colour is never the only signal: every status has a label and icon (app/utils/status.ts).

## 6. Repository map

```
app/                     Nuxt pages + components (Nuxt UI v4, lime accent, light/dark/system)
  layouts/default.vue    top navbar (nav, one search box → ?q=, live dot, plan usage limits, Pause all, Settings modal); no sidebar
  components/PauseAllButton.vue     navbar "Pause all": the Pause call on every working session; then "Undo pause" / "Pausing (n)"
  pages/index.vue        Live overview: state tabs, Filter popover, Today strip, Crew view by default, ?view=list (session list + docked detail pane); activity
  components/SessionRow.vue         one row of the live list (Approve / Deny inline)
  components/PinButton.vue          pin a session (composables/usePins.ts, localStorage `observer:pins`, max 30): pinned sessions lead
                                    the board in pin order (index.vue `groups`: a "Pinned" group first, so first in Crew) and
                                    stay on it while Idle. Crew: footer button; List row: corner button (hover, or while pinned)
  pages/project.vue      Project detail (?id=<lowercased path>)
  pages/projects/index.vue  Projects: rename, colour (palette popover → POST /api/projects/color; badge via app/utils/projectColor.ts), New chat, remove
  pages/history|analytics|approvals|settings.vue   (analytics: per day, tokens by project/model/agent, per project per week, 10 most expensive sessions, model families, tools)
  components/SessionInspector.vue   session detail: docked pane on Live (list view, ≥1024px), slide-over elsewhere (opens with the caret in the reply box; drag its left edge to resize, 420px to the whole window, kept in localStorage; `layouts/default.vue`); ?session=<id>&tab=
                                    Overview: "Current task" header (scrolled up: "Your prompt" = the last of your messages above the chat's top,
                                    click scrolls to it, "Back to the current task" to the end; owner's request 2026-12-19), conversation + side column (Subagents, Usage, Activity = this session's events like Live
                                    activity), hidden/shown by the toggle by Current task (localStorage `observer:inspector-side`); beside the chat the column is as
                                    tall as the chat card and scrolls inside (owner's request 2026-12-20); an
                                    unsent reply is kept per session (`observer:draft:<id>`, files not kept). Files picked for a reply show as
                                    thumbnails (`AttachmentDrafts.vue`, object URLs): image / video / audio / PDF open in a viewer before sending. The slide-over is not modal,
                                    so the code panel works beside it
  components/SessionTabs.vue        tabs above the session panel (docked and slide-over): sessions opened lately, up to 8 (localStorage
                                    `observer:session-tabs`), status dot, × or middle-click removes the tab; closing the open one opens the next
  components/DeskRewind.vue         the Rewind dialog (§4c Rewind)
  components/ChatLine.vue           one conversation line. Settings → General → Chat look (browser-local, `useChatBubbles()`, default on): like
                                    Claude Desktop, your messages in bubbles on the right, Claude's text plain, tool runs in words
                                    (`toolsSummary()`, `ToolGroup.vue`); off: the Claude Code terminal (>, dots, ⎿ results)
  components/AnsweredQuestions.vue  an answered AskUserQuestion in the conversation: question, your answer, all options on click
                                    (`answers` of the chat entry, from the transcript's `toolUseResult`; a declined one stays a tool line)
  components/ModelMenu.vue          model + effort button under the message box (running New Chat)
  components/ContextGauge.vue       context gauge there, with what fills the window; `basic` = bar and % only, on the Crew card (colours `--viz-cat-1…8` in main.css)
  components/CodePanel.vue          code panel (left): file names in the chat (`code`, file links, Read/Edit/Write lines; a name
                                    without its folder is looked up by `/api/code/find`; Edit
                                    opens at its first changed lines) open here (`useCodePanel()`), CodeMirror 6 (`app/lib/codemirror.ts`,
                                    loaded on demand: syntax colours, folding, search), the range highlighted and the rest dimmed,
                                    folder tree (`CodeTree.vue`) from the session's folder (⋯ → Browse files; ⋯ → Memory files = `MemoryFiles.vue`,
                                    the CLAUDE.md / rules / auto-memory files that apply there, `/api/claude/memory`), edit + Ctrl+S
                                    (`/api/code/*`, `server/utils/code.ts`); polls for Claude's edits, 409 on a stale save; the range chip's × or Esc clears the highlight;
                                    Live toolbar "Code" (left end, before the state tabs) opens it at the active session's folder
                                    (`useActiveSession()`: the session last opened, set in layouts/default.vue, marked on its Crew
                                    card with a lime outline; the tree follows it). It floats over the page full height like the session slide-over
                                    and above it (z: slide-over 40 < code panel 45 < dialogs/menus 50, app.config.ts; the board doesn't move). Tree width: drag its edge (double-click resets)
                                    A .md file opens rendered (`Markdown.vue`; links resolve from the file's folder), "Show code" switches to
                                    the editor; a request with lines opens in code. Owner's request 2026-12-18.
                                    Tabs under the header (VS Code-like): one per opened file + one reused "Changes" tab for git diffs; click,
                                    middle-click/× closes, Alt+PageDown/PageUp/W; hover shows the full path, right-click a menu (copy path, copy relative
                                    path, show in Explorer/Finder, close, others, to the right, all; asks once for unsaved edits); switching keeps a tab's unsaved text (in memory, not its undo),
                                    lines, code/preview and scroll; only closing a dirty tab asks; max 12 (least recently used clean one closes);
                                    per root folder (the active session's), paths + positions in localStorage `obs-code-tabs`. Closing the panel only hides it.
                                    Left rail: Files / Git / Search (`obs-code-mode`). Search (`CodeSearch.vue`, Ctrl+Shift+F, prefilled with a one-line selection):
                                    `/api/code/search` = `git grep` (-F, or -P for regex; ignored files out) else a walk reading files ≤ 1 MB;
                                    case / whole word / regex toggles, up to 2000 hits grouped by file, a hit opens the file at its line.
                                    Replace (chevron): matches shown struck → replacement; Replace all or one file (group header) after an
                                    inline confirm (warns about tabs with unsaved edits) → `POST /api/code/replace` (`replaceInFile()` in code.ts:
                                    line by line like the search, `$1` with regex, EOL/BOM kept; binary, non-UTF-8, symlinks skipped), then re-search + poll.
                                    Git (`CodeGit.vue`, `/api/git/*`, `server/utils/git.ts`, read-only,
                                    execFile without a shell): current branch's last N commits (Settings `gitCommits`, default 30) + uncommitted on top, files of the selection
                                    below as ONE combined diff (parent of oldest selected → newest, like an MR); a file opens read-only with
                                    `markDiff()` add/del line marks (removed lines inline; the gutter shows the file's own line numbers, blank on removed lines: `fileLines` in codemirror.ts).
                                    Speed (2026-12-19; each git call ~50 ms on Windows): repo root cached per folder, log's git calls in parallel,
                                    files/diff between two commits cached (100 results); loaders on the commit list, files and editor, newest click wins
  components/GalleryPanel.vue       Live toolbar "Gallery" (next to Code; the state tabs are centred) (`useGalleryPanel()`): a left panel built like the code panel (same place, own
                                    width `obs-gallery-width`; opening one closes the other): files Claude wrote/edited (`/api/gallery`, from
                                    `files_changed`; script-made files when the shell command or its output names them, or in a git repo
                                    when `git status` shows them changed during the call: `recordRepoFiles()`, previewable kinds, ≤ 50, or in a folder the user's messages name: `recordPromptFolders()`) for the active session / its project / all, kind filter
                                    Designs / Images / 3D / Docs; thumbnails grid, a pick opens large beside the list; Office files, .blend and .fbx open in their
                                    app (`/api/gallery/open`, explorer.exe, document and 3D types only), Show in Explorer, Show code, open the session.
                                    Owner's request 2026-12-20: anything new that needs a panel follows the code panel's pattern
  components/FilePreview.vue        a file rendered: HTML (sandboxed iframe, clickable, relative links work), SVG/images, video, PDF, .glb/.gltf
                                    (`ModelView.vue`: three.js, loaded on demand, no web addresses; ADR 0025);
                                    `thumb` = quarter-scale non-interactive. URLs from `server/utils/preview.ts`: `/preview/<token>/<rel>`,
                                    token per folder per server run, CSP sandbox (opaque origin) except PDF. The code panel opens .html/.svg
                                    rendered with Show code (like .md), images/video/PDF rendered only (no editor)
  composables/useHotkeys.ts         Settings → Shortcuts (`HotkeySettings.vue`, localStorage `observer:hotkeys`): one capture-phase
                                    window listener (layouts/default.vue) → `onHotkey(action)` handlers; code panel actions first,
                                    taken only while the panel is open and focus is in it or on nothing that types. Defaults: Go to file
                                    Ctrl+P, Go to symbol Ctrl+Shift+O (New chat's keys outside the panel), Find Ctrl+F (CodeMirror search), Search in files Ctrl+Shift+F,
                                    Next/Previous/Close tab Alt+PageDown / Alt+PageUp / Alt+W (Ctrl+Tab, Ctrl+PageUp/Down, Ctrl+W are the browser's),
                                    Code panel Ctrl+Shift+E, Gallery Ctrl+Shift+Y, New chat Ctrl+Shift+O. Editor group (`EDITOR_KEYS`): 26
                                    CodeMirror commands rebound by `editorKeymap()` (app/lib/codemirror.ts) at `Prec.highest`; a moved or
                                    switched-off ("") command's old key is swallowed. Shift+letter is written "Alt-A" (CodeMirror looks a
                                    shifted letter up as the capital first). Recording refuses plain keys and browser-reserved ones
                                    (Ctrl+W/T/N/Tab…); verified 2026-12-20 in headless Edge over CDP (19 checks)
  components/CodePalette.vue        the code panel's VS Code-like picker: files (`/api/code/files`, fuzzy, name matches first) and
                                    symbols (`app/utils/symbols.ts`: per-line patterns, no language server)
  components/CommandMenu.vue        the "/" commands-and-skills list (composables/useCommandPicker.ts), reply box and New Chat
  components/CrewView.vue           crew view (Live default): session cards with a robot per agent, animated by status; an Ultracode badge under the model while it is on in a running New Chat
  components/OfficeView.vue         Office view (Live ?view=office, ADR 0044): five desks to a floor in a 3D room seen isometrically (lib/office.ts, drawn only on a
                                    change; desk places in lib/officeLayout.ts so three.js loads with the room); each desk's captain and up to 3
                                    working subagents are CrewBots laid over it ("+n" for more), the captain cut at the desk's back edge (clip-path); desk lights =
                                    `--st-dot` (statusColor(), redrawn on a status or Settings → Colours change and on webglcontextrestored); a session keeps
                                    its desk while on the board (hidden by a filter too, `onBoard`; idle/ended give it up unless pinned; desks and floor in
                                    useState, so they outlast an unmount), a newcomer takes the first free one; the room's WebGL context is released
                                    on unmount (forceContextLoss, else Chrome's ~16-context limit can blank the Crew robots); a floor with no
                                    shown session is skipped (prev/next) and left for the nearest one; a card per desk below
  components/CrewBot.vue            one Crew robot (a still icon without WebGL): a 2D canvas filled by the shared stage in lib/robot.ts (three.js, drawn from code,
                                    cartoon shading; the ink outline is each shape drawn again from inside, moved outwards):
                                    one WebGL renderer for all robots (browsers allow ~16 contexts), a cell each, copied over;
                                    30 fps, nothing while off screen or in a hidden tab, one still picture with reduced motion.
                                    lib/robotMoves.ts: 5 or more moves per status, changed every 6 to 9 s, all shown before one repeats.
                                    A working subagent is Running (tool call open) or Thinking (`agentMeta()` in utils/status.ts)
  components/SettingsPanel.vue      settings in sections; navbar modal and /settings; Reset this section puts one section's standard values back
  components/ColorSettings.vue      Settings → Colours: background (one per theme), accent, main buttons, fill + border per robot status.
                                    useColors (localStorage `observer:colors`) → utils/colors.ts makes a style sheet (`<style id="obs-colors">`)
                                    laid over main.css; plugins/look.client.ts draws it before the first page (ADR 0036)
  components/CrewThemeSettings.vue  the robot button in the top bar, in its own window (ADR 0037), cards in a grid, search from 7 themes on, `CrewThemeStars.vue` = the star link: theme of main agents and of subagents, previews in any status, theme list, install from
                                    an address or folder. useCrewThemes (loaded before the first robot is drawn); lib/crewPuppet.ts turns a .glb into an
                                    actor for lib/robot.ts: cartoon materials + outline, fitted to the circle, `StatusColor`/`TypeColor` tinted, a missing
                                    status borrows one (`CREW_FALLBACK`). An actor that can't be loaded leaves the robot
  components/ClaudeSetup.vue        Settings → Claude Code (read-only, per folder): plugins, skills, MCP servers, agents, hooks
                                    from `/api/claude/inventory` (`server/utils/claudeConfig.ts`: `probeClaude()` in desk.ts =
                                    short hook-less `claude -p`, `initialize` + `mcp_status`; `claude plugin list --json`;
                                    settings files' `hooks`). ADR 0021: no writes to Claude Code's config from Settings
                                    Own skills, agents and each hook's settings file have Open (closes Settings, opens the code panel;
                                    `ownFiles()` in claudeConfig.ts: frontmatter `name:` else folder/file name; plugin ones have none)
                                    Permissions tab: allow / ask / deny rules, default mode, extra folders from the same settings files (read-only)
                                    Skill usage tab: loaded skills vs uses (`/api/claude/skill-usage`, `server/utils/skillUsage.ts`),
                                    unused first, token total as an estimate (listing chars ÷ 4)
  components/BarChart.vue           hand-built SVG bars (no chart library)
  plugins/live.client.ts            snapshot + EventSource, browser notifications
  plugins/external-links.client.ts  external http(s) link clicks → POST /api/open-url → default browser (the window's own Edge profile is signed in nowhere)
  utils/i18n.ts, locales/*.json   languages: `tr()`, `trn()`, one file per language (ADR 0038, how-to/translate-crewdeck.md); `trServer()` and
                                    `errorText()` for what the server wrote (`shared/serverTexts.ts`)
  composables/useCrewSounds.ts      a sound on Needs approval, Your turn, Failed (off by default, per browser, one window plays): the theme's file
                                    (`sounds`), else notes made with Web Audio
  components/WhatsNew.vue           CHANGELOG.md in a window (Settings → General), offered once when `version` in package.json changed
  utils/status.ts, utils/format.ts
server/
  api/events.post.ts     hook ingest (token checked)       api/stream.get.ts  SSE
  api/live.get.ts        live snapshot                       api/sessions, projects, approvals, analytics, settings, health
  adapters/types.ts      RuntimeAdapter + NormalisedEvent    adapters/claude-code/  mapping + transcript reader
  utils/reducer.ts       the state machine (core)            utils/views.ts  JSON views
  utils/db.ts            schema (CREATE IF NOT EXISTS)       utils/mask.ts   secret masking
  plugins/observer.ts    spool drain, open sessions (once), timers, usage sweep, retention, alert reminders, backup check (every 5 min)
  utils/backup.ts        copies of the database (better-sqlite3 `backup()`, in steps while the server goes on): when one is due, which old ones go
  api/events/[id].get.ts one event's hook payload, asked for when it is opened in Raw events (the session detail leaves payloads out)
  utils/approvalInput.ts the whole input of open approvals, in memory, with its hash (ADR 0035)
  utils/dashboardKey.ts  key, cookie and tickets of the dashboard (middleware/dashboardKey.ts; api/hello, api/ticket; ADR 0034)
  utils/childEnv.ts      environment for programs we start, without our own secrets
  plugins/pageCsp.ts     the page's content security policy   plugins/loopback.ts  listen on 127.0.0.1 only
  utils/mac.ts           macOS `open` and `osascript`, values only as arguments
  utils/linux.ts         Linux `xdg-open`, `notify-send`, zenity/kdialog, the first terminal and IDE on the PATH (ADR 0043)
  utils/alerts.ts        Windows toasts / macOS notifications + reminders             utils/open.ts   open folder in IDE / terminal, resume
shared/types.ts          types shared by server and app
hooks/hook.mjs           the hook (runs on the host)         hooks/install.mjs  installer / --uninstall
scripts/crew-theme-pictures.mjs  draws every animation of a theme as rows of still pictures (own code + light: crewPictures.page.ts, built with Vite, in a hidden
                         browser; `createScene()` of robot.ts) and names the ones that jump when they repeat (first against last picture, over 2 %)
scripts/crew-theme.mjs   checks a theme folder, or with --list every theme of crew-themes.json from GitHub (also in .github/workflows/check.yml)
scripts/tray.mjs, tray.ps1  the icon beside the Windows clock (a PowerShell child of the launcher, about 80 MB): number of chats in the attention
                         queue, click = window to the front, Quit = closes the window, which stops Crewdeck. Setting `trayIcon`. Not on macOS.
                         The server tells the launcher what to show (server/plugins/tray.ts, process.send), so no key goes over the port
scripts/desk.mjs         launcher (start.cmd, start.command): chat host + server, restart on exit 75, app window
  utils/crewThemes.ts    installed Crew themes in <data folder>/crew-themes/<id>/ (+ installed.json): `owner--name@<7 of the commit>` (versions stay side by side; before 2026-12-25 `owner--name`, still read) or `folder--name-<8 of the hash of its path>` (the same folder again replaces it; before 2026-12-29 `folder--name`, still read and kept); badge = `hash`; the card shows the day it was installed (`version` = that time, base 36; a folder read again gets a new one); checked by
                         shared/crewTheme.ts, rebuilt from known fields (`cleanModel`, ADR 0039), written to `.new-<id>`, then swapped (again for 2 s: Windows' virus scanner holds new files). List: crew-themes.json (shipped; names `crewdeck-theme-<name>`, exact commit)
  utils/update.ts        Crewdeck's own updates: check (git fetch; a release bundle: GitHub releases via scripts/release.mjs) and what blocks one; restart.ts runs it and "Rebuild and restart" (ADR 0033)
scripts/setup.mjs        install / update (also --in-app) / uninstall for both systems (ADR 0032)   scripts/paths.mjs  data folder and browser per system
scripts/deskHost.mjs     chat host: owns New Chats' claude processes (server/utils/deskHost.ts is its client)
scripts/importOld.mjs    one-off: history from the retired Docker version's observer.db (dry run; --apply backs up, adds only)
scripts/replay.mjs       simulated sessions for testing
```

