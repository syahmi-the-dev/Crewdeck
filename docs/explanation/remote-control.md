# Controlling Claude from the dashboard

Crewdeck started as a read-only observer. Three features let the browser act on a session: approve or deny
a permission request, stop a turn, and reply to an idle session. All three use the same trick: a hook that
**waits** for an answer from the server, while every other hook returns at once. Chats the dashboard starts itself
are controlled another way, over the process's stdin and stdout (see the end of this page). This page explains how
each works and where its limits come from.

## The rule they all follow

A hook must never break or slow Claude. Waiting is allowed only where the feature needs it, only while the user has
turned the feature on, and every wait has a timeout. When the dashboard is down, the hook gives up quickly and Claude
carries on as if Crewdeck did not exist.

## Approve or deny (PermissionRequest)

PermissionRequest is the one synchronous hook entry (timeout 3660 s).

1. The hook tags the request with its own id (`_observer.decisionId`), because the payload has no `tool_use_id`.
2. The ingest reply says how long to wait (`waitMs`): up to 1 hour for IDE and Desktop sessions when "wait until
   answered" is on; `remoteApprovalSeconds` for Terminal and unknown sources.
3. The hook polls `/api/approvals/decision` until the dashboard decides, the prompt is answered in Claude Code, or
   time runs out. Then it prints the decision, or nothing (Claude Code's own prompt decides).

In the IDE and Desktop the normal prompt shows at the same time, and the first answer wins. Questions from
AskUserQuestion arrive the same way; the answers go back as `updatedInput` with the original input plus `answers`.

Browser approval is always "once". It never sends `updatedPermissions`, so the browser can't widen what Claude may
do in future. See [ADR 0005](decisions/0005-browser-approval-once-with-origin-guard.md).

Prompts that arrive only as a Notification (for example Claude Code asking to allow a command that auto mode
blocked) have no PermissionRequest, so they can't be answered from the browser. The UI says so.

## Stop

Installed with `node hooks/install.mjs --stop`. PreToolUse then runs `hook.mjs --gate` synchronously (timeout 10 s).
When Stop was pressed, the ingest reply says `stop` and the hook prints `{"continue": false}`. Every agent of the
session stops at its next tool call until the turn ends or a new prompt comes. Text Claude is already writing still
finishes.

Pause is the soft form, on the same `--gate` entry (hook v11+). The navbar's "Pause all" calls
`POST /api/sessions/:id/pause` for every working session. The tool call is not blocked: the ingest reply carries a
`pause` text, the hook prints it as `hookSpecificOutput.additionalContext`, and the agent reads it next to the tool's
result. The main agent is asked to finish the step in hand, wait for its subagents, summarise and end its turn; each
subagent is asked to return with a short report. Every agent is told once. Because the agent decides how to wrap up,
nothing is cut off mid-step, but it is a request: an agent can take several tool calls to comply. There is no resume;
a paused session continues with a new prompt or a dashboard reply. Claude Code only.

Cost: about 75 ms per tool call; about 190 ms when the dashboard is down (the tool still runs). That is why it is
opt-in. See [ADR 0007](decisions/0007-stop-at-next-tool-call.md).

Both were verified on a live hook-driven turn on 2026-12-18 with `scripts/stopPause.test.mjs` (Haiku, a task of 8 Read
calls): Stop and Pause each ended the turn after the first Read, with "Stopped from Crewdeck" and "Paused from Crewdeck
". See [test-a-change.md](../how-to/test-a-change.md#test-stop-and-pause-on-a-live-turn).

## Reply from the browser (experiment, off by default)

Hooks can't type into Claude Code's chat. What they can do is wake an idle session: a Stop hook with
`asyncRewake: true` that exits with code 2 delivers its stderr to the model.

1. After each turn, a second Stop entry (`hook.mjs --wake`) registers at `/api/replies/wait` and polls
   `/api/replies/next` every 2 s, for up to 1 hour.
2. A reply typed in the session panel is stored. The waiting hook picks it up, writes it to stderr and exits 2.
3. No UserPromptSubmit fires for this, so the server sets Thinking and the last prompt itself (`deliverReply()`).

Replies typed while Claude works are queued and delivered by the next Stop. Files attached to a reply are saved to
`~/.the-observer/replies/<id>/` and their host paths are appended, because Claude Code does not expand `@file` in
hook messages. `/skill args` parts are rewritten into "call the Skill tool" instructions, because a hook message
can't run a slash command.

Claude Code labels the delivered text "not user input" and tells the model not to treat it as approval. So a
dashboard reply works for questions and new tasks, but Claude will ask for approvals to be typed in Claude Code.
See [ADR 0006](decisions/0006-reply-through-stop-hook-rewake.md).

## Chats the dashboard starts (Desk chats)

The three features above work around one fact: the dashboard does not own the session, so it can only act through
hooks. A chat started with New Chat is different. The server runs `claude` itself in headless stream-JSON mode and
holds its stdin and stdout, so it has a real control channel:

| Feature | Session started elsewhere (hooks) | Desk chat (stdio) |
|---|---|---|
| Send a message | Stop hook wakes an idle session; text is "not user input" | A real user turn; slash commands and skills run |
| Approve or deny | Opt-in; races Claude Code's own prompt | The only place to answer (`can_use_tool` request) |
| Stop | At the next tool call, opt-in hook | Interrupt at once, like Esc |
| Model, effort, mode | Not possible | Switched mid-chat, applied when Claude confirms |
| Side question | Not possible | `/btw`, answered without stopping the turn |

The board still comes from the hooks for both kinds; the driver fills only these gaps. Approvals keep the browser
rule: once only, never `updatedPermissions`. An interrupt fires no Stop hook, so the driver reports the end of the
turn from the stream's result line. See [ADR 0015](decisions/0015-new-chat-drives-headless-claude-code.md).

## What can't be done

For sessions started outside the dashboard:

- Change a running session's model or effort: no hook can, and `/model` sent as a reply arrives as text.
- Put a reply into Claude Code's own chat history as a user message: hooks can only add context.
- Run built-in commands such as `/compact` or `/clear` from a reply: they are not skills.

A Desk chat can do all three, but only while its process runs. It ends when the launcher stops (on a bare server: with the
server); sending to it again resumes it.
