# HTTP API reference

Source: [server/api/](../../server/api/), guards in [auth.ts](../../server/utils/auth.ts). The server listens on
`127.0.0.1:4317` on the host.

## Guards

| Guard | Who may call | Used for |
|---|---|---|
| `requireHookToken` | Requests with header `x-observer-token` equal to `OBSERVER_TOKEN` | Everything the hook sends |
| `requireDashboardOrigin` | Loopback `Host` and an `Origin` equal to `http://<Host>` | Actions that change what Claude does |
| `requireDashboardRead` | Loopback `Host`, and `Sec-Fetch-Site` of `same-origin` or `none` when sent | Everything the dashboard reads |

Every route has one of these. Before them, when the launcher started the server, a middleware asks for the dashboard's
cookie ([dashboardKey.ts](../../server/utils/dashboardKey.ts), [ADR 0034](../explanation/decisions/0034-the-dashboard-has-a-key-and-the-hook-checks-the-server.md)):
401 without it, except for the hook's routes, `GET /api/hello` and `/preview/<token>/`.

Any new endpoint that controls Claude must use `requireDashboardOrigin`. See
[privacy-and-security.md](../explanation/privacy-and-security.md).

## Called by the hook

| Method and path | Guard | Purpose |
|---|---|---|
| `POST /api/events` | token | Ingest one hook payload (or an array) → `{ok, applied}`. The reply can also carry `waitMs` (PermissionRequest), `stop` + `stopReason` or `pause` (a gated PreToolUse), and `refreshLimits`. |
| `GET /api/approvals/decision?rid=` | token | Poll for the dashboard's decision on a permission request. |
| `POST /api/replies/wait` | token | The Stop `--wake` hook registers as the session's reply waiter. |
| `GET /api/replies/next` | token | Poll for a reply to deliver. Rewrites `/skill` parts and appends attached file paths. |
| `POST /api/limits` | token | Plan usage limits from the status line (can raise a window's % or start a newer window, but never changes one `--limits` read that hasn't ended) or `--limits` (replaces the reading). |

## Called by the dashboard to control Claude

| Method and path | Guard | Purpose |
|---|---|---|
| `POST /api/approvals/:id/decide` | origin | Approve, deny or answer questions (once only): `{behavior: 'allow' \| 'deny', seen?, answers?, message?}`. `seen` (needed for allow): the `hash` from the row below, or `quick` of the live data when the request fits one line; 409 otherwise ([ADR 0035](../explanation/decisions/0035-an-approval-covers-what-was-shown.md)). `answers` (allow only) maps each question to its answer; `message` (deny only) is the reason. 409 when the request no longer waits. A Desk chat's request is answered over stdio at once. |
| `GET /api/approvals/:id/input` | read | The whole request, not masked → `{input, hash}`. 404 when it is answered, or when the server restarted since (an IDE or terminal session). |
| `POST /api/sessions/:id/reply` | origin | Send or queue a reply: `{text, attachments?}` (up to 8000 characters, up to 10 refs from `/api/attachments`) → `{ok, queued}`. 409 when the session can't take a reply. |
| `DELETE /api/sessions/:id/reply` | origin | Take back a queued reply (Edit, Delete) → `{text, attachments}` as typed. 409 when it was already sent. |
| `POST /api/sessions/:id/stop` | origin | Ask every agent of the session to stop at its next tool call. A live Desk chat is interrupted at once instead (`{ok, interrupted: true}`). 409 when the hook can't stop it or Claude is not working. |
| `DELETE /api/sessions/:id/stop` | origin | Undo a Stop not yet taken. |
| `POST /api/sessions/:id/pause` | origin | Pause: sets `sessions.pause_requested`; each agent gets a wrap-up instruction with its next tool call, which still runs. 409 unless `stop_gate` is 2 (hook v11+ with `--stop`) and Claude is working. |
| `DELETE /api/sessions/:id/pause` | origin | Undo a Pause. Agents already told keep the instruction. |
| `POST /api/attachments` | origin | Upload a file for a reply or a New Chat's first message (up to 25 MB each). |
| `POST /api/limits/refresh` | origin | Ask the next Claude Code hook event to refresh usage limits. |
| `POST /api/desk/:id/rewind` | origin | Rewind a New Chat to just before one of your messages (`ts` of its `messages` row). `{ts, dryRun: true}` → `{canRewind, error, filesChanged[], insertions, deletions, text, first}` (Claude Code's `rewind_files` dry run). `{ts, files?, conversation?}` → `{id, files: {changed} \| null, text}`: `files` restores what Claude's file tools changed after it; `conversation` forks the chat before it under a new `id` (the old one ends, reason `rewind`). 409 while Claude works or when there is no checkpoint; an ended chat is resumed first. Source: [desk.ts](../../server/utils/desk.ts) `rewindDesk`. |
| `POST /api/desk/start` | origin | New Chat: `{cwd, prompt, model?, effort?, ultracode?, mode?, worktree?, attachments?}` → `{id}`; starts Claude Code driven by the dashboard. `worktree: true` runs it in its own git worktree (`--worktree chat-<id8>`; 400 when `cwd` is not in a git repository). `cwd` must be an existing folder; `prompt` 1 to 100 000 characters, or empty with `attachments` (as in send, below). `effort`: `low`, `medium`, `high`, `xhigh`, `max`, else none. `ultracode: true` turns Claude Code's Ultracode on before the first message. `mode`: `default`, `acceptEdits`, `plan`, `auto`; anything else (New Chat sends `settings`) means the folder's `defaultMode` from Claude Code's settings. |
| `POST /api/desk/:id/send` | origin | A user turn for a Desk chat: `{text, attachments?}` (up to 100 000 characters, up to 10 refs from `/api/attachments`, sent as host paths for Read). During a turn Claude takes it in after the current tool call; subagents it waits on are moved to the background so it doesn't wait for them. A chat whose process ended is resumed with `claude --resume` (started anew under its id if it never started). 409 when the session is not a Desk chat. |
| `POST /api/desk/:id/settings` | origin | Switch a Desk chat's `model`, `effort` (`low`…`max`), `ultracode` (boolean) or permission `mode` (same values as start); at least one. Applied when Claude confirms. |
| `GET /api/desk/default-mode?cwd=` | read | New Chat's "Claude Code default": the `permissions.defaultMode` Claude Code's settings give that folder (user, then project, then project local; `auto` only from the user file) → `{mode}`. |
| `GET /api/desk/commands?cwd=` | read | New Chat's `/` picker: the commands and skills Claude Code offers in that folder (a short `claude` start with hooks off, asked only `initialize`; cached 10 min). |
| `GET /api/desk/models` | read | The model pickers (New Chat, a Desk chat panel): Claude Code's models with their version → `[{value, id, label, effort, efforts, older, ultracode}]` (`DeskModel`), e.g. `opus` → "Opus 5.5", `default` → "Default (Opus 5.5)"; `effort` = what that model runs at when none is given (from Claude Code's settings; `null` when it has none). From the last `initialize` and `get_settings` answers (a chat or the probe; older "overflow" models have `older: true`; `efforts` is empty for a model without effort levels; `ultracode`: the model has it and Claude Code allows it here). |
| `POST /api/desk/:id/send-now` | origin | Send now on a waiting message: the shell command Claude waits on goes on in the background, so everything that waits is read at once. 409 when nothing waits. |
| `DELETE /api/desk/:id/queued?key=` | origin | Take back a message Claude has not read yet (Edit, Delete; `key` from `desk.queued`) → `{text, attachments}` as typed. 409 when Claude has read it. |
| `POST /api/desk/:id/fork` | origin | Fork any session at one of Claude's replies: `{at}` = the uuid of its transcript line (first part of the `chat` entry's `key`) → `{id}`, a New Chat that knows the conversation up to and including it. 404 when the reply isn't in the transcript. |
| `POST /api/desk/:id/interrupt` | origin | Stop the current turn (`/api/sessions/:id/stop` does the same for a Desk chat). |
| `POST /api/desk/:id/close` | origin | End a Desk chat's Claude Code process. |
| `POST /api/gallery/open` | origin | `{path, reveal?}`: opens a document (Office types, CSV, RTF, PDF) or 3D file (.blend, .fbx, .glb, .gltf) in its app through `explorer.exe` (macOS: `open`), or with `reveal` shows any file selected in Explorer. Other types are refused (400): opening them this way could run them. |
| `POST /api/server/restart` | origin | Settings → Rebuild and restart: builds into `.output-next`, then the server exits with code 75 and the launcher swaps the build in and starts it again. 409 when not started by the launcher, or in a release bundle (no source). Returns the state below. |
| `POST /api/server/update` | origin | Settings → Updates → Update: `{commit}` = the `update.target` the page showed (409 when it is not the newest any more); installs it (`setup.mjs update --in-app`; a release bundle: `{commit}` is the version, `setup.mjs update --release=<version>` with the bundle's Node.js), then restarts like the row above. 409 when not started by the launcher, when there is no newer version, or when the folder can't update itself (the message says why). Returns the state below. |
| `POST /api/server/update-check` | origin | Check now: `git fetch` in Crewdeck's folder (a release bundle: newer releases on GitHub that have its system's archive; `commits` then lists them, `short` = the version). Returns the state below. |
| `POST /api/desk/:id/btw` | origin | `/btw`: `{question}` (up to 4000 characters) → `{id}`; a side question answered from the chat's context without interrupting it (answer arrives in `desk.btw`). |
| `DELETE /api/desk/:id/btw` | origin | Dismiss a `/btw` answer (`?btw=<id>`), or all. |
| `GET /api/desk/:id/mcp` | read | A running Desk chat's MCP servers, from its own Claude Code (`mcp_status`) → `[{name, status, scope, transport, tools, target, error}]`. `status`: `connected`, `pending`, `needs-auth`, `failed`, `disabled`. `target` is the command line or URL, masked. 409 when the chat is not running; 504 when Claude Code does not answer in 15 s. |
| `POST /api/desk/:id/stop-task` | origin | `{taskId}` = a subagent's agent id → control `stop_task`: stops that one subagent (background ones keep running after the turn), the turn goes on. The agent is marked Stopped and its open tool calls closed at once. 400 for a bad id; 409 when the chat is not running; 502 when Claude Code refuses. |
| `POST /api/desk/:id/mcp` | origin | `{name, op}` with `op` `on`, `off` (`mcp_toggle`) or `reconnect` (`mcp_reconnect`, up to 60 s) → the new list, as above. Claude Code saves on/off for the chat's folder in `~/.claude.json` (`disabledMcpServers`), like `/mcp`, so later sessions there get it too. 400 for another `op` or no `name`. |
| `GET /api/git/log?root=&limit=` | read | Code panel → Git: `{repo: false}`, or `{repo: true, top, branch, dirty, commits: [{hash, short, author, date, subject}]}` for the newest `limit` (default 30, max 500) commits of HEAD (current branch only). `dirty`: uncommitted changes exist. |
| `GET /api/git/files?root=&from=&to=` | read | Files changed across a selection as one combined diff (like a merge request): from the parent of `from` (oldest selected commit) to `to` (newest, or `worktree` for uncommitted changes; `from=worktree` = HEAD against the working tree, untracked files included) → `[{path, oldPath, status}]` (`A`, `M`, `D`, `R`, `C`). Hashes must be 7–40 hex characters. |
| `GET /api/git/diff?root=&from=&to=&path=&oldPath=` | read | One file's combined diff as the whole file → `{path, binary, text, kinds}`: `text` holds every line in order (removed ones included), `kinds[i]` is `add`, `del` or `null`. Paths must be relative to the repository, no `..`. 413 over 4 MB. Read-only: only `git log`, `status`, `diff`, `ls-files` and `rev-parse` run, without a shell. |
| `GET /api/claude/inventory?cwd=&fresh=1` | read | Settings → Claude Code, read-only → `ClaudeInventory` ([shared/types.ts](../../shared/types.ts)): `plugins` (`claude plugin list --json`), `skills`, `agents` (`file` when it is the user's or the folder's own .md), `outputStyles` and `version` (`initialize`), `mcp` (`mcp_status`, asked again each second up to 10 times while a server is `pending`), `hooks` and `permissions` (`rules` allow/ask/deny, `defaultMode`, `directories`) (from `~/.claude/settings.json` and the folder's `.claude/settings(.local).json`, with `file`; commands masked; `observer: true` marks Crewdeck's own), `errors`. Read with a short headless `claude` start in `cwd` (default the home folder), hooks off, no model call (about 3 s). Cached 1 minute per folder; `fresh=1` reads again. |
| `GET /api/claude/memory?cwd=` | read | Session ⋯ → Memory files → `{path, kind, size, mtime}[]` in load order: `user` (~/.claude/CLAUDE.md); per folder from the drive down to `cwd` `project` (CLAUDE.md, .claude/CLAUDE.md), `local` (CLAUDE.local.md), `rules` (.claude/rules/*.md); `auto` (~/.claude/projects/<folder>/memory/*.md). Only files that exist; contents not sent. Source: [memory.get.ts](../../server/api/claude/memory.get.ts). |
| `GET /api/claude/skill-usage?days=30` | read | Settings → Claude Code → Skill usage, read-only → `SkillUsageReport`: `skills[]` (`name`, `description`, `loaded`, `uses`, `lastUsed`, `tokens`) sorted loaded first, fewest uses first; `unusedCount`, `unusedTokens`, `loadedTokens`. Loaded = skill listings in the newest sessions' transcripts (`readSkills`); uses = `Skill` tool calls (`plugin:` prefix ignored) + `/name` at the start of a user message in the last `days` (1–365, default 30). `tokens` is an estimate: characters of the `- name: description` line ÷ 4. No Claude Code start, so quick. Source: [skillUsage.ts](../../server/utils/skillUsage.ts). |
| `POST /api/folders/pick` | origin | Open the system's folder dialog on the host (`from?` = start folder) → `{path}` (`null` when cancelled; 409 while one is open; 501 on systems other than Windows and macOS). |
| `POST /api/sessions/:id/open` | origin | Jump to the session on this machine: `{target: 'ide' \| 'terminal' \| 'resume'}` → `{ok, opened}` (the program's name). `ide` opens the session's folder in the Antigravity IDE (the only launcher so far; 422 when it isn't installed). `terminal` opens a Windows Terminal tab in the folder (Command Prompt when `wt.exe` is missing). `resume` runs `claude --resume <id>` in such a terminal, for an Ended session only (409 otherwise, since a session still open would get a second Claude Code client). 400 bad target or missing folder, 404 unknown session, 422 a folder not on a local drive (or a `;` in it for Windows Terminal), 501 on other systems than Windows. Source: [open.ts](../../server/utils/open.ts). |
| `POST /api/backup` | origin | Settings → Data → Back up now: copies the database to the saved folder → the state below, when done. A failure is in `error`, with status 200. |
| `GET /api/backup` | read | The last backup → `{at, file, size, error, running, folder, dataDir}` (`folder` = the one used when none is chosen). |
| `GET /api/events/:id` | read | Session panel → Raw events: the masked hook payload of one event → `{payload}`, `null` when it is no longer kept or the event is Crewdeck's own. |
| `POST /api/alerts/test` | origin | Settings → Alerts → Send a test notification: shows one desktop notification → `{ok}`. 501 on systems other than Windows and macOS. |
| `PUT /api/code/file` | origin | Code panel save: `{path, content, hash, eol, bom, force?}` → `{hash, mtime, size}`. 409 when the file changed on disk since `hash` was read (or is gone), unless `force`. 415 when the file on disk is not UTF-8, also with `force`. Line endings and BOM written back as the file had them; up to 5 MB. |
| `POST /api/code/replace` | origin | Code panel Search → Replace: `{root, q, regex?, case?, word?, replace, files?}` → `{files, replacements, skipped}`. Matches like `/api/code/search` (line by line; `$1`, `$&` in `replace` when `regex`); `files` (relative to `root`) limits it, else every file with a match (`git grep -l`, or a walk of files ≤ 1 MB). Each file re-read and written back with its line endings and BOM; binary, non-UTF-8, symlinked and > 5 MB files skipped. 400 for a path outside `root`, a bad regex or one that matches empty text. Source: [replace.post.ts](../../server/api/code/replace.post.ts). |
| `POST /api/projects` | origin | Add a folder as a project: `{path, title?}` → `{id, path}`; the folder must exist (400 otherwise). `title` (up to 120 characters) becomes the display name. Called after the "Allow Claude Code to work in this folder?" popup. |
| `POST /api/projects/hide`, `DELETE /api/projects/hide?id=` | origin | Projects → remove from the list: `{id}` sets `projects.hidden_at` (DELETE = Undo). Sessions, History and Analytics are kept; any later activity in the folder (a hook event, Add project, New Chat's Allow) clears it. |

## Read by the dashboard

| Method and path | Guard | Purpose |
|---|---|---|
| `GET /api/stream` | read | Server-Sent Events: live updates. |
| `GET /api/live` | read | Snapshot for the Live page. Sessions with an event in the last 24 hours, and every New Chat that is still running. |
| `GET /api/sessions` | read | History list, without chats where nothing was ever asked (`USED_SESSION_SQL` in views.ts) (`q`, `status`, `project`, `model`, `from`, `to` filters; `limit`, `offset`). `q` also searches the stored conversation (`messages`); `matches` maps a session id to its newest matching message `{role, ts, text}` (cut around the hit). |
| `GET /api/gallery` | read | Gallery: files from `files_changed` (Write/Edit, files a shell call named and changed, and files changed in a folder the user's messages name) that can be previewed or opened in an app (`previewKind()` in shared/types.ts), newest first, one per path, up to 300: `[{path, name, kind, url, ts, tool, sessionId, sessionTitle, projectId, projectName, exists, size}]`. `session`, `project`, `group` (`design`, `image`, `model`, `doc`) filters. |
| `GET /api/preview/url?path=&root=` | read | A preview URL for a file: `/preview/<token>/<path inside root>`, root = `root` when the file is inside it, else the file's folder. |
| `GET /preview/<token>/<path>` | loopback Host + token | The file, served for a rendered preview. The random token (made per server run) stands for one folder; paths outside it are 404. CSP `sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads` on all but PDF (opaque origin: a mockup's scripts can't call the API), `no-store`, byte ranges. A folder serves its `index.html`. |
| `GET /api/sessions/:id` | read | Session detail, including the last 30 conversation messages and `chat`: those messages with Claude's thinking, text and tool calls read from the transcript (masked, never stored). A tool result with pictures has `images` (their number). |
| `GET /api/sessions/:id/image` | read | A picture in a tool call's result, read from the transcript: `?tool=<tool call id>&n=<0…>`. PNG, JPEG, GIF or WebP; 404 when it isn't there. |
| `GET /api/sessions/:id/skills` | read | For `/` in the reply box → `[{name, description, argumentHint?, kind?}]`: a running Desk chat's commands and skills (from Claude Code's `initialize`, plus `/btw` when missing), a closed one's from a probe of its folder, otherwise the skills in the transcript (adapter `readSkills`). |
| `GET /api/files/<ref>` | read | Attachment bytes (byte ranges, sandbox CSP). |
| `GET /api/code/file?path=` | read | Code panel: a file's raw text (absolute path anywhere on disk; not masked, by the owner's choice) with `hash`, `mtime`, `size`, `eol`, `bom`. 404 missing, 413 over 5 MB, 415 binary (NUL in the first 8000 bytes) or a device or pipe, 400 relative or network (`\\server\…`) paths, except WSL (`\\wsl.localhost\<distro>\…`, `\\wsl$\…`). `Z:` means `Z:\`, `/mnt/c/…` means `C:\…`. |
| `GET /api/code/find?root=&ref=` | read | A file the chat named without its folder: `{path}` or null. Looks in `root`, then where that project's chats last wrote files, then the only file of the project with that name, then folders those chats' shell commands went to with `cd` (`findNamed()` in code.ts). |
| `GET /api/code/stat?path=` | read | `{mtime, size, hash}` or null; the panel polls it every 3 s to notice Claude's edits. |
| `GET /api/code/files?root=` | read | Go to file (Ctrl+P): `{files, truncated}`, every file under `root` relative to it: `git ls-files -co --exclude-standard` in a repository, else a walk skipping `.git`, `node_modules` and build folders. Up to 50 000, cached 20 s. |
| `POST /api/desk/continue` | origin | `{target, from?}`: continue an earlier Claude Code session (any source) as a New Chat with `claude --resume`; `from` is closed. Answers `{id}`. 409 when it is still open in a terminal or the IDE. |
| `POST /api/sessions/:id/rename` | origin | `{title}`: the session's name (empty: back to Claude Code's own title). A running New Chat also gets control `rename_session`. |
| `POST /api/desk/:id/remote` | origin | `{enabled}`: Remote Control on/off for a running New Chat (control `remote_control`). Answers `{url}`, the claude.ai session link (null when off); 502 when Claude Code refuses (plan or org policy). `enabled: true` also connects a lost one again. The session's `desk.remoteLost` is `dropped`, `elsewhere` or `policy` while the connection is lost (then `desk.remote` is null). |
| `GET /api/code/search?root=&q=` | read | Search in files (Ctrl+Shift+F): `{files: [{path, hits: [{line, col, text}]}], total, truncated}`. `regex=1` (Perl-style), `case=1`, `word=1`. `git grep --untracked` in a repository (ignored files left out, 50 hits per file), else a walk reading files ≤ 1 MB, binary skipped. Up to 2000 hits; a bad regex → 400 with git's message. |
| `GET /api/code/tree?dir=` | read | One folder level for the code panel's tree: `[{name, dir}]`, folders first, natural order, `.git` and `node_modules` skipped, up to 5000. |
| `GET /api/projects`, `GET /api/projects/detail` | read | Projects list (without hidden projects and system-temp folders; each with `color` and `colorFrom` `own` / `palette` / null) and one project (`?id=`). |
| `GET /api/approvals` | read | Approvals page. |
| `GET /api/analytics` | read | Analytics page (`?days=&tzOffset=`): per day, `byProject`, `byModel`, `byAgentType`, `tools`, plus `byWeek` (`{weeks: [Monday ms], projects: [{id, name, total, weeks[]}]}`, top 8 projects + "Other", Monday weeks in the viewer's time zone) and `topSessions` (10 by tokens, with `models` split per model for the cost estimate). |
| `GET /api/limits` | read | Latest plan usage reading, or null. |
| `GET /api/settings` | read | Current settings. |
| `GET /api/crew-themes` | read | Crew themes: `{current: {captain, bolt}, installed, list}` (`CrewThemes` in `shared/crewTheme.ts`; an empty id = the robots, `random` = each agent its own). |
| `GET /api/crew-themes/:id/:file` | read | A `.glb` of an installed theme; any other name → 404. |
| `GET /api/crew-themes/stars` | read | `{"owner/name": stars}` of the listed and installed Crew themes, from GitHub, kept 10 minutes; what GitHub does not answer is missing. |
| `GET /api/health` | read | Health check. |
| `GET /api/hello?nonce=` | read | "Is this Crewdeck?" → `{name, hook, dashboard}`: HMAC-SHA256 of `hook:<nonce>` with the hook token and of `dashboard:<nonce>` with the dashboard key; `null` without that secret or for a nonce that is not 32 to 64 hex characters. |
| `POST /api/ticket` | header `x-crewdeck-key` | The launcher asks for a ticket that signs a browser in once → `{ticket}`. |
| `GET /api/server/restart` | read | `{available, bundle, autoUpdate, updated, startedAt, hostChats, relaunch, reinstall, kind: rebuild/update, state: idle/building/restarting/failed, since, error, log, update}` (`ServerState`). `log`: the output's last 4 000 characters. `reinstall`: the install file to run again when the installed hook is not this version's, else null. `startedAt`: when this server process started; the page reloads when it changes. `relaunch`: the launcher or chat host (in a bundle also its Node.js) changed since it started. `bundle`: a release bundle (ADR 0041), so no Rebuild and restart. `autoUpdate`: Install updates automatically can work here (a bundle that knows a release key). `updated`: `{from, to}` when this server is the first start of a new version, else null. `update`: `{checkedAt, commits: [{short, date, subject}], target, blocked, error}` from the last check (at most 50 commits). |

## Dashboard state changes

Not control of Claude, but they change what the dashboard does (settings switch approve and reply from the browser on), so they use the same guard.

| Method and path | Guard | Purpose |
|---|---|---|
| `PUT /api/settings` | origin | Save settings (only the keys in [settings.md](settings.md)). |
| `PUT /api/crew-themes/current` | origin | `{captain?, bolt?}`: the theme of main agents and of subagents; `""` = the robots, `random` = each agent its own. 404 when it is not installed. |
| `POST /api/crew-themes/install` | origin | `{repo}` (GitHub address or `owner/name`) or `{folder}`: checks a theme and installs it (another commit of a repository goes beside the ones you have, a folder replaces itself) → `{id, unchanged, themes}`. 422 with `data.problems` when it is not good (the old one stays), 404 not found, 409 while another install runs, 502 when GitHub does not answer. |
| `DELETE /api/crew-themes/:id` | origin | Removes an installed theme; where it was in use the robots come back. |
| `POST /api/projects/rename` | origin | Set a project's display name. |
| `POST /api/open-url` | origin | `{url}`: opens an `http(s)` link in the default browser (`explorer.exe <url>`), because the dashboard window's own Edge profile is signed in nowhere. 400 for any other scheme. The dashboard sends every external link click here (`app/plugins/external-links.client.ts`). |
| `POST /api/open-browser` | origin | Settings → General → Open in my browser: opens Crewdeck in the default browser, signed in with a ticket. |
| `POST /api/projects/color` | origin | `{id, color}`: `#rrggbb` sets the project's badge colour, `null` goes back to the palette's colour, else picks a new automatic one (away from the old). 400 for another format, 404 for an unknown id. Publishes the board's sessions of that project again. |
| `POST /api/sessions/:id/dismiss` | origin | Move a session out of the attention queue (status Idle "Dismissed"). |
