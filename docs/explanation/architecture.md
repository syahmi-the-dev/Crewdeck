# Architecture

How an event travels from a Claude Code session to the browser, how the dashboard drives the chats it starts
itself, and why each part exists.

## The path of one event

```
Claude Code (any workspace, on the Windows host)
   │  hook event JSON on stdin
   ▼
~/.the-observer/hook.mjs   async, always exits 0; spools to spool.jsonl if the server is down
   │  POST http://127.0.0.1:4317/api/events   header x-observer-token
   ▼
Server on the host                Nuxt 4 + Nitro (node .output/server/index.mjs), 127.0.0.1:4317
   server/adapters/claude-code raw hook payload  ->  NormalisedEvent
   server/utils/reducer.ts     NormalisedEvent   ->  SQLite state (the status machine)
   server/utils/views.ts       SQLite            ->  SessionView JSON
   server/api/stream.get.ts    Server-Sent Events -> browser
   (reads transcripts at their host paths, for tokens, titles and the conversation)
   ▼
Browser: Nuxt pages (SPA, ssr: false), Nuxt UI
```

1. **Hook.** Claude Code runs a shell command on each lifecycle event. The installer registers `hook.mjs` for 15
   events. The hook adds a timestamp and version, posts the payload, and exits. It never blocks Claude, except where
   a feature needs an answer (see [remote-control.md](remote-control.md)). Why hooks: [ADR 0001](decisions/0001-hooks-not-mcp-reporting.md).
2. **Adapter.** The Claude Code adapter maps each hook payload to a `NormalisedEvent` with one `kind`
   (`tool.started`, `turn.finished`, ...). Knowledge of Claude Code's payload and transcript shapes stays here. There
   used to be a second adapter, for Antigravity's own agents; it was removed. See
   [ADR 0004](decisions/0004-runtime-adapter-boundary.md) and [ADR 0014](decisions/0014-claude-code-only.md).
3. **Reducer.** One function applies a normalised event to the database: it creates sessions, agents and tool calls,
   and moves the status machine. See [status-model.md](../reference/status-model.md).
4. **Views and stream.** `views.ts` turns rows into the JSON the pages need. After each change the server publishes
   the session on an in-process bus, and `/api/stream` pushes it to every open page.
   The same publish step hands the view to [alerts.ts](../../server/utils/alerts.ts), which shows a Windows
   notification when a session starts to need you (see [Alerts from the server](#alerts-from-the-server)).
5. **Background jobs** ([observer.ts](../../server/plugins/observer.ts)): drain the spool, add the sessions that were
   open before the start ([openSessions.ts](../../server/utils/openSessions.ts), asks `claude agents --json` once), run status timers every
   15 s, send notification reminders every 15 s, sweep transcripts for tokens every 30 s, delete old data every 6 h.

## Chats the dashboard starts (Desk chats)

New Chat starts Claude Code from the dashboard: one headless `claude` process per chat, driven over stdin and stdout in
stream-JSON. That module, [desk.ts](../../server/utils/desk.ts), is called the driver. Under the launcher the processes
run on the **chat host** ([deskHost.mjs](../../scripts/deskHost.mjs)), a separate small process, so a server restart
does not end them; the driver reaches them through [deskHost.ts](../../server/utils/deskHost.ts) and picks them up
again when it starts ([ADR 0023](decisions/0023-chat-host-outlives-server-restarts.md)). A bare server starts them itself.

```
Browser: New Chat, reply box, model / effort / mode dropdowns, Stop, Approve
   │  POST /api/desk/*, /api/approvals/:id/decide, /api/sessions/:id/stop   (dashboard origin only)
   ▼
Server: server/utils/desk.ts (the driver)
   │  (under the launcher: through the chat host, scripts/deskHost.mjs, which owns the processes and their pipes)
   │  stdin:  user turns, control requests (interrupt, set_model, set_permission_mode,
   │          apply_flag_settings, get_settings, get_context_usage, side_question,
   │          mcp_status, mcp_toggle, mcp_reconnect)
   │  stdout: permission requests (can_use_tool), control answers, live text, result lines
   ▼
claude -p --input-format stream-json --output-format stream-json --permission-prompt-tool stdio
   │  (env OBSERVER_DESK=1, runs in the chosen folder)
   │  fires the same hooks as any session
   ▼
hook.mjs  ->  /api/events  ->  adapter  ->  reducer   (the normal path above, source "Desk")
```

The driver sits beside the hook path, not in place of it. The board, the conversation and the token counts of a Desk
chat come through the hooks and the transcript, like any other session. The driver adds only what hooks can't do:
it creates the session row at once, answers permission requests (the hook skips them when it sees `OBSERVER_DESK`),
interrupts, switches model, effort and mode, lists the chat's MCP servers and turns them on, off or reconnects them,
streams the text Claude is writing, and reports a turn that ended without
a Stop hook (an interrupt, or a process that died). Why stream-JSON and not a terminal or the SDK:
[ADR 0015](decisions/0015-new-chat-drives-headless-claude-code.md). Labels and defaults come from Claude Code's own
answers: [ADR 0018](decisions/0018-desk-chats-follow-claude-code-defaults.md). How this compares with controlling
other sessions: [remote-control.md](remote-control.md).

The same control channel also answers questions without a chat. A **probe** (`probeClaude()` in desk.ts) is a short
`claude -p` start in a folder with hooks off that is sent only control requests, never a prompt, so it costs no tokens.
New Chat's `/` picker uses one (`initialize`, `get_settings`). Settings → Claude Code
([claudeConfig.ts](../../server/utils/claudeConfig.ts), `ClaudeSetup.vue`) uses one too (`initialize`, `mcp_status`),
adds `claude plugin list --json` and the hook entries of the settings files, and shows what a new session in that
folder loads. It is read-only: see [ADR 0021](decisions/0021-claude-code-inventory-read-only.md).

Without the chat host the processes live only as long as the server; with it, until the launcher stops. On start, the server ends the turn of any Desk chat its previous run
left "working" and that no longer runs. Sending to an ended chat starts `claude --resume` under the same session id.

## Code panel and folder picker

Two features touch the machine directly, outside the hook path:

```
Browser: code panel (CodeMirror), file tree        Browser: "Choose…" folder
   │  GET  /api/code/file|stat|tree  (read guard)      │  POST /api/folders/pick  (dashboard origin)
   │  PUT  /api/code/file            (origin guard)    ▼
   ▼                                                 server/utils/folders.ts
server/utils/code.ts                                   PowerShell -> Windows folder dialog on the host
   reads and saves local files on demand; nothing stored
```

The code panel opens files named in the conversation, highlights the lines Claude touched, browses the session's
folder and saves edits. It polls for Claude's changes and refuses a stale save. The folder picker exists because a
browser page can't learn a folder's real path; the server, on the same machine, shows the Windows dialog and returns
the path. Both are why the app runs on the host. The guards are in
[privacy-and-security.md](privacy-and-security.md); the choice to show files raw is
[ADR 0016](decisions/0016-code-panel-shows-local-files-raw.md).

## Alerts from the server, and jumping to a session

The point of the board is that no session waits unnoticed. Browser notifications only work while a dashboard page is
open and allowed to notify, so the server also shows Windows notifications itself:

```
reducer: publishSession(view)            plugin timer, every 15 s
   │                                        │
   ▼                                        ▼
alerts.ts: alertOnChange(view)          alerts.ts: remindWaiting()
   status became Needs approval / Failed    still waiting after reminderMinutes? (max 3)
   (Your turn if chosen)                    │
   └──────────────┬─────────────────────────┘
                  ▼
showToast(): one PowerShell at a time, WinRT ToastNotificationManager
   click -> http://localhost:<port>/?session=<id>
```

The module keeps what it last saw of each session in memory, so a server restart doesn't replay old waits as news.
Each session has one notification at a time (the tag is the session id). Why a server-side toast:
[ADR 0019](decisions/0019-windows-toasts-from-the-server.md). Because the server stops when its `start.cmd` window
closes, the toasts help while that window is minimised or behind others, or with `start.cmd --no-window`.

From a session's ⋯ menu the server can also open the session's folder in the IDE or a terminal, or resume an ended
session in a terminal ([open.ts](../../server/utils/open.ts)). The session's own IDE is tried first (Antigravity IDE,
VS Code, Cursor), through a list that other IDEs can join: [ADR 0020](decisions/0020-open-in-ide-antigravity-only.md).

## Why tokens come from transcripts

Hook payloads carry no token counts. Claude Code writes every assistant message, with `message.usage`, to a
`.jsonl` transcript. The server reads new lines from the last offset (`transcript_offsets`), deduplicates by
`message.id`, and stores one `usage` row per message. The same pass picks up the session title (`ai-title` lines)
and each message's reasoning effort.

There is no file watcher (it began in Docker, which got no file-change events). Transcripts are read on Stop,
SubagentStop, throttled PostToolUse, and by the 30 s sweep.

## Why one app on the host

One Nuxt 4 app holds both the pages and the API (Nitro). SQLite is a single file in a local data folder. There is no
database server and no login; the only other processes are the `claude` chats the server starts itself. It runs on
the Windows host, not in Docker, because it starts `claude`, opens Windows dialogs and reads files where they are. See
[ADR 0002](decisions/0002-one-nuxt-app-in-docker-with-sqlite.md) and its successor
[ADR 0013](decisions/0013-run-on-the-windows-host.md).

## The browser side

- `app/plugins/live.client.ts` loads a snapshot, then keeps an `EventSource` open. It closes the stream on
  `pagehide` and reopens it on `pageshow`, because Chrome allows only 6 connections per host and a page in the
  back/forward cache would otherwise hold one.
- Live updates must never move the user's selection or scroll. Board order uses
  [stableOrder.ts](../../app/utils/stableOrder.ts): an active card keeps its slot, quiet ones settle into sorted order
  around it.
- The Live page has two views: Crew (default, one animated robot per agent) and a list with a docked detail pane.
- In Crew and list, keyboard keys walk the "Needs you" queue ([useTriage.ts](../../app/composables/useTriage.ts)):
  `j`/`k` move a highlight, `Enter`/`o` open, `r` reply, `a`/`d` approve once or deny. They call the same endpoints as
  the buttons, so they need no server support.

## Repository map

| Path | What is there |
|---|---|
| `app/` | Nuxt pages, components, client plugins, utilities |
| `server/api/` | HTTP routes ([http-api.md](../reference/http-api.md)) |
| `server/adapters/claude-code/` | Hook payload mapping, transcript and conversation reader |
| `server/utils/` | Reducer, views, database, masking, auth, settings, replies, limits, the Desk driver (`desk.ts`), code panel (`code.ts`), folder picker (`folders.ts`), Windows notifications (`alerts.ts`), open in IDE or terminal (`open.ts`), Settings → Claude Code inventory (`claudeConfig.ts`) |
| `server/plugins/observer.ts` | Background jobs |
| `shared/types.ts` | Types used by both server and pages |
| `hooks/` | `hook.mjs` and `install.mjs` |
| `scripts/` | Launcher, chat host, replay simulator, tests |
| `skills/` | Project skills for agents, such as docs-keeper |
