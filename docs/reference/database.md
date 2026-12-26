# Database reference

Source: [db.ts](../../server/utils/db.ts). One SQLite file, `observer.db`, in `OBSERVER_DATA_DIR`. The server's own
default is `./data`; `start.cmd` ([scripts/desk.mjs](../../scripts/desk.mjs)) sets it to
`%LOCALAPPDATA%\the-observer\data` when it is not set. WAL journal mode.

The schema is `CREATE TABLE IF NOT EXISTS`. Columns added after the first release are added at start-up with
`ALTER TABLE ... ADD COLUMN` when `PRAGMA table_info` does not list them. That check also runs on a new file, so
several columns (`sessions.title`, the reply, Stop and Pause columns, `agents.pause_told`, `projects.hidden_at`,
`usage.effort`, `usage.cache_write_1h`, `messages.attachments`) exist only there, not in the `SCHEMA` string. There
are no migration files.

| Table | Key | What it holds |
|---|---|---|
| `events` | `id` | Every normalised event: kind, tool, one-line summary, tone. Feeds the timeline and Live activity. `payload` is always null since 2026-12-26 (kept so that an older Crewdeck can open the file). |
| `event_raw` | `event_id` | The masked hook payload of an event (up to 8000 characters), for Raw events. Kept 3 days ([ADR 0040](../explanation/decisions/0040-raw-hook-data-in-its-own-table.md)). |
| `projects` | `id` (forward-slash `cwd`, lowercased except on Linux: `folderKey()`) | Folder path, name, optional `display_name`, first and last activity. `hidden_at`: see below. `color`: `#rrggbb`, chosen on Projects or given automatically (`ensureProjectColor()` in [palette.ts](../../server/utils/palette.ts): a hue far from the others) when the project has no colour in `OBSERVER_PROJECT_PALETTE`; null = the palette's colour. |
| `sessions` | `id` | Runtime, project, source (`Desk` for a New Chat, shown as "Crewdeck"), model, permission mode, status and since when, last prompt and message, title, transcript path, turns, time waited for you. Reply columns: `reply_waiter`, `reply_until`, `reply_text`, `reply_files`. Stop and Pause columns: `stop_gate` (0 no gate, 1 gate, 2 gate that can also pause), `stop_requested`, `pause_requested`. New Chat columns: `desk_remote` (Remote Control wanted again on a resume), `desk_model` and `desk_effort` (what it runs at, for a resume; null = not known yet), `desk_ultracode` (1 = Ultracode on, turned on again on a resume). |
| `agents` | `id` | Main agent and subagents: parent, type, description, spawning tool call, status, final message, transcript path. `pause_told`: when this agent got the Pause instruction. |
| `tool_calls` | `id` | One row per tool call: tool, input summary, start, end, duration, ok, error. |
| `tasks` | `session_id, task_id` | Claude's own task list, for "n of m tasks". |
| `bg_tasks` | `session_id, task_id` | Background shell and Monitor tasks the session left running (`kind`, masked `label`, `started_at`, `expires_at` for a Monitor's timeout, `ended_at`). Running = not ended, not expired, started in the last day. Retention deletes old rows. |
| `approvals` | `id` | Permission requests: tool, input summary, requested and resolved times, outcome. Browser approval: `request_id`, `remote_until`, `decision`, `decision_data`, `input_json`. New Chat: `tool_use_id`, the call it waits for. |
| `usage` | `message_id` | Tokens per assistant message (deduplicated by message id): input, output, cache read, cache write, `cache_write_1h`, model, `effort`. |
| `transcript_offsets` | `path` | How far each transcript file has been read. |
| `files_changed` | `id` | Paths written or edited, by which tool. |
| `messages` | `id` | Conversation view: role (`user`/`assistant`), `via` (`ide`/`observer`), masked text, `attachments` JSON. |
| `settings` | `key` | `app` = the settings JSON ([settings.md](settings.md)); `limits` = the latest plan usage reading; `context_window` = `{max, compactAt}` a New Chat last got from Claude Code (`get_context_usage`), used for other sessions' context gauge; `backup` = the last copy made. |

## Columns with more than one writer

| Column | Written by | Read by |
|---|---|---|
| `projects.hidden_at` | `POST /api/projects/hide` sets it (time of hiding); `DELETE /api/projects/hide` clears it; `ensureProject()` in [reducer.ts](../../server/utils/reducer.ts) clears it when newer activity arrives (any hook event in the folder, `addProject()` from Add project or New Chat's Allow). | `GET /api/projects` leaves hidden rows out. Sessions, History and Analytics ignore it. |
| `sessions.pause_requested` | `POST /api/sessions/:id/pause` sets it; `DELETE` clears it; the reducer clears it on a new prompt, turn end, turn failure and session end. | `pauseAtTool()` in the reducer; `SessionView.pause` in [views.ts](../../server/utils/views.ts). |
| `agents.pause_told` | `pauseAtTool()`, once per agent per Pause (a value older than `pause_requested` does not count). | The reducer (Your turn "Paused from Crewdeck"), `SessionView.pause` (`told`). |

## Rules

- Never store file contents. Write and Edit content becomes its size; see [mask.ts](../../server/utils/mask.ts).
- Every stored string goes through `mask.ts` first.
- Retention (every 6 hours) deletes rows older than `retentionDays`, and `event_raw` rows after 3 days.
- Something large that is kept for a shorter time than its row gets its own table: setting a column to null gives no space back.
- The write log (`observer.db-wal`) goes back to 16 MB after a larger write (`journal_size_limit`).
- `add` is an SQLite keyword: never use it as a column alias.
