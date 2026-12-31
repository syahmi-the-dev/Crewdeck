# Crewdeck — project guide for agents

Read this before changing anything in this repo. It records what Crewdeck is, why it is
built this way (including the original brainstorm), how it works, and the traps already found.

Contributor docs (Diataxis: tutorials, how-to, reference, explanation, decision records): [docs/](docs/README.md).
After a change to behaviour, architecture, hook, API, schema or settings, update them with the `docs-keeper` skill
(`skills/docs-keeper/`, versioned; bump its version when you change the skill).

---

## 1. What it is

A local, browser-based dashboard that shows every Claude Code agent running on your
machine: which project (workspace folder) each session is in, what it is doing, whether
it needs you, its subagents, tool calls, files changed and token usage.

- Single user, single Windows machine, no login. Runs on the host with Node (no Docker): `start.cmd` (see README),
  opened at http://localhost:4317.
- Claude Code only. (Antigravity's own agents were supported once through a second adapter; removed. Claude Code running
  inside the Antigravity IDE is still covered: its source shows as "Antigravity".)
- Name: **Crewdeck** (until 2026-12-24 "The Observer"; internal names keep it: `~/.the-observer`, `%LOCALAPPDATA%\the-observer`,
  `OBSERVER_*`, `.obs-*`; don't rename them, installs depend on them). "Desk" stays only in internal names (New Chat's stored source, shown as "Crewdeck" by `sourceLabel()`, `desk.ts`, `scripts/desk*.mjs`,
  `OBSERVER_DESK_*`). An older Docker version came first; `scripts/importOld.mjs` imports its history.

## 2. Origin and key decisions (the brainstorm)

**The question:** can one dashboard show all Claude agents (Claude Code inside several
Antigravity workspaces + Claude Desktop) and what each is working on — and does it cost many
tokens for agents to report their status?

**Answer that shaped everything:** use Claude Code **hooks**. Hooks are shell commands Claude
Code runs on lifecycle events (prompt submitted, tool used, approval requested, subagent
started/stopped, turn finished, failure, session end). They run *outside the model*, so
reporting costs **zero tokens** and never depends on the agent remembering to report.
The rejected alternative — giving agents an MCP `report_status` tool — costs ~100–300 tokens
per call plus the tool schema in every turn, and is unreliable.

Coverage: Claude Code in Antigravity, in the Claude Desktop **Code tab**, and in the terminal
all fire the same hooks. **Not covered:** ordinary Claude Desktop chats (no hooks) and
other LLMs' agents (Antigravity's own built-in agents included).

**Changes made to the owner's original UI requirements** (agent = session or subagent, status model from real hook
signals, real progress only, attention queue first, cards neutral): see
[implementation notes §2](docs/reference/implementation-notes.md#2-changes-made-to-the-owners-original-ui-requirements).

**Key decisions:**

| Topic | Decision |
|---|---|
| OS | Windows; macOS since 2026-12-24, written without a Mac; run on Apple silicon by contributors since 2026-12-26, parts still unconfirmed (ADR 0032); Linux since 2026-12-26, written without a Linux desktop and not yet run on one (ADR 0043) |
| Delivery | One Nuxt 4 app (Nitro backend inside) running on the Windows host, browser UI (Docker dropped: the app starts `claude` itself). From a git clone, or a release bundle with its own Node.js (ADR 0041) |
| Users | One user on their own device, nothing to type. The hook has a token, the dashboard a key: the launcher signs its window in (ADR 0034). |
| Main use | One view across Claude Code sessions in many Antigravity workspaces |
| Runtimes | Claude Code only |
| Storage | One SQLite file in a local data folder (`OBSERVER_DATA_DIR`). No DB server. |
| Billing | Built for subscription plans: show tokens; cost hidden by default (optional "API-equivalent estimate" in Settings) |
| Global agent knowledge | Do NOT put hook knowledge in global CLAUDE.md / Antigravity rules — hooks need no agent cooperation and global text costs tokens every session. This file is project-scoped on purpose. |

## 3. Architecture

```
Claude Code (any workspace, on the Windows host)
   │  hook event JSON on stdin
   ▼
~/.the-observer/hook.mjs  (async, always exits 0; spools to spool.jsonl if the server is down)
   │  POST http://127.0.0.1:4317/api/events   header x-observer-token
   ▼
Server on the host  (Nuxt 4 + Nitro, node .output/server/index.mjs, 127.0.0.1:4317)
   server/adapters/claude-code   raw hook payload → NormalisedEvent
   server/utils/reducer.ts       NormalisedEvent → SQLite state (status machine)
   server/utils/views.ts         SQLite → SessionView JSON
   server/api/stream.get.ts      Server-Sent Events → browser
   ▲ reads transcripts (~/.claude/projects) for token usage
   ▼
Browser: Nuxt pages (SPA, ssr:false), Nuxt UI
```

Under `start.cmd` the launcher (`scripts/desk.mjs`) runs two processes: the **chat host** (`scripts/deskHost.mjs`,
127.0.0.1:4316, random token) that owns New Chats' `claude` processes, and the server. The server can restart without
ending New Chats (§4c, ADR 0023).

Paths (env, host defaults): `OBSERVER_DATA_DIR` (SQLite; `start.cmd` → `scripts/desk.mjs` sets `%LOCALAPPDATA%\the-observer\data`
when unset (moved there from `the-observer-desk` at the first start after 2026-12-20), the bare server falls back to `./data`), `OBSERVER_SPOOL_DIR` (hook spool file and files sent
with replies under `replies/`, default `~/.the-observer`; `replyHostPath()` still honours the Docker-era `OBSERVER_HOOK_DIR` first), `OBSERVER_PROJECT_PALETTE` (repos.json with `repos[].name` + `mermaid_color`: default project colours; unset = automatic colours), `OBSERVER_UPLOADS_DIR` (files attached in Claude Code, default
`~/.claude/uploads`). Transcript paths from hook payloads are read as they are. `.env` (the hook token, port, `TZ`) is written by
`hooks/install.mjs`.

## 4. Where the detail is

The per-feature detail lives in [docs/reference/implementation-notes.md](docs/reference/implementation-notes.md) (same
section numbers as this file used before 2026-12-22). **Read the section for the area you change before you change it**;
it records payload shapes, control requests, verified behaviour and traps that are not obvious from the code.

| Area | Section |
|---|---|
| Hook events → reducer effects; Stop/Pause gate; remote approval; reply `--wake`; attachments; skills in replies; tokens, titles, effort from transcripts; plan usage limits | §4 |
| New Chat (Desk): driver, approvals, interrupt, model/effort/mode, commands, live text, context gauge, /btw, messages, stop subagent, Remote Control, Rewind, /rename, /clear, /resume, MCP, start retries, chat host, Rebuild and restart, end; the conversation view (`ChatLine.vue`, `readChat`) | §4c |
| Windows alerts and reminders, waiting count, keyboard triage, jump to session (IDE / terminal / resume) | §4d |
| Every component and server file, incl. the code panel (tabs, search/replace, git), gallery, previews, hotkeys, Settings → Claude Code | §6 |

Other references: [hook events](docs/reference/hook-events.md), [HTTP API](docs/reference/http-api.md),
[database](docs/reference/database.md), [settings](docs/reference/settings.md),
[status model](docs/reference/status-model.md), [hook and installer](docs/reference/hook-and-installer.md).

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

One line each; what every file does is in [implementation notes §6](docs/reference/implementation-notes.md#6-repository-map).

```
app/                     Nuxt pages + components (Nuxt UI v4, lime accent, light/dark/system; SPA, ssr:false)
  layouts/default.vue    navbar (nav, search ?q=, live dot, usage limits, Pause all, Crew theme, Settings), global hotkeys, active session
  pages/index.vue        Live: state tabs, Filter, Today strip, Crew (default) / ?view=office (desks in a 3D room, ADR 0044) / ?view=list, activity; pinned sessions first (usePins)
  pages/                 project, projects, history, analytics, approvals, settings
  components/            SessionInspector (session panel), SessionTabs, ChatLine, ModelMenu, ContextGauge, CrewView/CrewBot, OfficeView, SessionTree,
                         CodePanel/CodeTree/CodeGit/CodeSearch/CodePalette, GalleryPanel/FilePreview, NewChatButton,
                         Desk* (Rewind, Resume, Remote, Mcp), ApprovalPrompt, SettingsPanel, ColorSettings, CrewThemeSettings, ClaudeSetup, MemoryFiles
  composables/           useHotkeys, useTriage, useCommandPicker, …   plugins/live.client.ts  snapshot + SSE
  utils/status.ts, format.ts, stableOrder.ts, symbols.ts            lib/codemirror.ts, robot.ts + robotMoves.ts (3D Crew robots), crewPuppet.ts (Crew themes), office.ts + officeLayout.ts (Office room)
server/
  api/                   events.post (hook ingest), stream.get (SSE), live, sessions, projects, approvals, desk, code,
                         git, gallery, claude, analytics, settings, health, …
  adapters/claude-code/  the only place that knows hook payload and transcript shapes (chat.ts = conversation reader)
  utils/reducer.ts       the state machine (core)        utils/views.ts   SQLite → SessionView JSON
  utils/db.ts            schema (CREATE IF NOT EXISTS)   utils/mask.ts    secret masking
  utils/backup.ts        copies of the database (Settings → Data)
  utils/desk.ts          New Chat driver                 utils/deskHost.ts  client of the chat host
  utils/mac.ts           macOS open/osascript (values only as arguments; `isMac`)   utils/linux.ts  xdg-open, notify-send, zenity/kdialog, terminal, IDE (`isLinux`)
  utils/                 alerts, open, code, git, preview, folders, files, claudeConfig, skillUsage, restart, update, …
  plugins/observer.ts    spool drain, open sessions (once), timers, usage sweep, retention, alert reminders
shared/types.ts          types shared by server and app; crewTheme.ts = Crew theme format and check   crew-themes.json = the theme list
hooks/hook.mjs           the hook (runs on the host)     hooks/install.mjs  installer / --uninstall
.github/workflows/       check.yml: tests and build on Windows, macOS and Linux, links and theme list on Windows, on every pull request; release.yml: bundles on a v* tag (signed on the owner's computer, ADR 0042)
scripts/                 desk.mjs (launcher), setup.mjs (install/update/uninstall), bundle.mjs (release bundle with its own Node.js, ADR 0041), release.mjs + sign-release.mjs (GitHub releases, signatures, ADR 0042), paths.mjs, deskHost.mjs (chat host), tray.mjs (icon beside the Windows clock), nextStepMcp.mjs (New Chats' next-step card), replay.mjs, crew-theme.mjs (check a Crew theme), crew-theme-pictures.mjs (draw its animations), *.test.mjs,
                         importOld.mjs
```

## 7. Running and testing

```bash
# production (Windows host)
install.cmd                       # Node check, then scripts/setup.mjs: npm ci, hook, build, shortcuts (update.cmd, uninstall.cmd too; macOS: *.command)
node scripts/bundle.mjs           # release bundle for this system in dist/ (build + scripts + its own Node.js; ADR 0041)
start.cmd                         # host, see README: build if needed, run on http://localhost:4317

# development
npm install && npm run dev        # http://localhost:3000, data in ./data
OBSERVER_URL=http://127.0.0.1:3000 node scripts/replay.mjs   # 9 simulated sessions, 4 projects
OBSERVER_URL=http://127.0.0.1:3000 node scripts/replay.mjs --check   # same, then asserts statuses, tasks, masking
npm test                                                             # ~5 s, no server: i18n.mjs (texts against the language files) + stableOrder.test.mjs (board ordering) + format.test.mjs (tool runs in words) + robotMoves.test.mjs (3D robots) + reducer.test.mjs (hook payload → adapter → reducer → SQLite state; add a case when an event's effect changes) + safety.test.mjs (what the security audit closed) + colors.test.mjs (the user's own colours) + crewTheme.test.mjs (what is a good Crew theme) + chatText.test.mjs (JSON in the chat, tips)
npm run test:update              # ~15 s, no network: the Update button's work on a stand-in clone (setup.mjs --in-app, server/utils/update.ts)
npm run test:release             # a few s, no network: a release bundle's update from a stand-in GitHub on localhost (setup.mjs --release, scripts/release.mjs)
OBSERVER_URL=http://127.0.0.1:4318 node scripts/remoteApproval.test.mjs  # real hook + browser approve/deny (throwaway server only)
node scripts/desk.test.mjs        # New Chat end to end against real Claude Code (Haiku/Sonnet, a few cents); own server on :4319
OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/deskHost.test.mjs   # New Chat survives a server restart (host :4322, server :4323; Haiku, cents)
OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/deskStart.test.mjs  # New Chat with no `claude`: retry, Failed, comes back (Haiku, a cent); own server on :4321
OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/dashboardKey.test.mjs  # dashboard key, hook's check of the server (no Claude, ~5 s); own server on :4324
OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/remoteControl.test.mjs  # Remote Control lost and back, running chats stay on the board (stand-in, no Claude, ~45 s); server :4326, stand-in :4327
node scripts/launcherGone.test.mjs  # server and chat host end when the launcher is killed (no Claude, ~10 s; needs a build); host :4328, server :4329
node scripts/stopPause.test.mjs   # Stop + Pause on a live hook-driven `claude -p` turn (Haiku, cents); needs --stop install; own server on :4320

# throwaway test server on :4318 (live one untouched), own data folder; replay transcripts are read at their paths
npx nuxt build && PORT=4318 HOST=127.0.0.1 OBSERVER_DATA_DIR=<TEMP>/observer-data OBSERVER_SPOOL_DIR=<TEMP>/observer-spool node .output/server/index.mjs
```

Check after changes: `npx nuxt build` succeeds; replay script populates every page; light and
dark mode both readable; `/api/health` OK.

## 8. Claude Code only

Crewdeck handles Claude Code only. `server/adapters/claude-code/` is the one place that knows Claude Code's hook payload
shapes; the reducer, store, API and UI work on NormalisedEvents. Keep payload-specific parsing in the adapter.

## 9. Conventions and rules

- Privacy: everything stays local; port bound to 127.0.0.1. Only requests out: the update check (`git fetch`; in a release bundle the GitHub releases API, and a click on Update downloads from GitHub; setting `checkUpdates`, ADR 0033/0041), and GitHub for the stars when the Crew theme window opens and on a click on Install/Update of a Crew theme (ADR 0037). Mask every stored string through
  `server/utils/mask.ts`. Never store file contents (Write/Edit content → size only). Prompt
  storage can be turned off. Attachments are read on demand, never copied into the DB: `/api/files` (`requireDashboardRead`)
  answers only a loopback Host and the dashboard's own page (`Sec-Fetch-Site`), takes only `<root>/<folder>/<name>`, and
  sends a sandbox CSP so an attached SVG can't run script on the dashboard's origin.
- Code panel (owner's choice, 2026-12-17): reads any absolute local path and shows it raw, `.env` included (not masked:
  shown, never stored), and saves edits. Reads use `requireDashboardRead`, saves `requireDashboardOrigin`; network paths
  are refused (Windows would send credentials) except WSL distros (`\\wsl.localhost\<distro>\`, `\\wsl$\<distro>\`, checked
  after resolving; also what a drive mapped onto WSL points at), `Z:` → `Z:\`, `/mnt/c/…` → `C:\…`; a save is refused when the file changed since it was opened.
- Previews (`/preview/<token>/…`): a file Claude made may run script, so it is served under a CSP sandbox (opaque origin,
  no access to the API) except PDF (Chrome won't render one sandboxed); the token limits it to one folder. ExitPlanMode
  approvals keep the plan up to 60 000 characters (other inputs: 2 000 per string) and render it as Markdown.
- Every GET route calls `requireDashboardRead`, every other one `requireDashboardOrigin` (the hook's: `requireHookToken`).
- What others wrote runs nothing (docs/explanation/privacy-and-security.md): text to HTML only through `Markdown.vue`; `git` only
  through `git()` in `server/utils/git.ts`; Claude Code only by `claudeExe()`, no shell; programs get `childEnv()`; a path from
  outside goes through `codePath()` before it is touched. An inline script or an outside address on the page is blocked by its CSP.
- Every text on screen goes through `tr()`/`trn()` with the text written out (ADR 0038, docs/how-to/translate-crewdeck.md); outside a component as a getter. What the server writes: English there, listed in `shared/serverTexts.ts`. After new texts: `node scripts/i18n.mjs --write`, then translate them in `app/locales/`.
- Crew themes (ADR 0037) are data only, never code: whatever a theme brings goes through `checkCrewTheme()` (`shared/crewTheme.ts`) before it is kept, and three.js gets only the file `checkGlb()` rebuilt (`clean`, ADR 0039), never the maker's.
- An approval carries the hash of the whole request as shown (`approvalInput.ts`, ADR 0035). Never approve from the masked copy.
- The hook must never block or break Claude: async, short timeout, spool on failure, `exit 0`.
  Only exceptions: PermissionRequest waits, and only while remote approval is on; PreToolUse `--gate` (opt-in `--stop`)
  waits for the ingest reply (1 s fetch timeout, always exit 0; for a Pause it prints `additionalContext` and the tool runs); the Stop `--wake` entry waits
  in the background (asyncRewake, never blocks Claude) and exits 2 only to deliver a dashboard reply. In IDE/Desktop hosts the
  prompt shows alongside and the first answer wins; in a terminal the prompt may wait for the hook (unverified).
- Approve/deny (`/api/approvals/:id/decide`) changes what Claude does: `requireDashboardOrigin` accepts only a
  loopback Host and a same-origin `Origin` (blocks other websites and DNS rebinding). Keep that on any new
  endpoint that controls Claude. Browser approval is "once" only; never send `updatedPermissions`.
- No fake telemetry: no invented progress %, label estimates, show "as of" for token counts.
- Live activity: a subagent's tool calls (`tool.started` with an agent id) are in the feed under the "Subagent actions"
  filter, hidden from "All events"; the snapshot and the browser keep them in a separate cap (100 / 150) so they
  can't push other events out. The main agent's tool calls stay out of the feed. No extra hooks or tokens.
- Live updates must not move the user's selection or scroll; filters live in the URL query.
  Board cards and groups use `app/utils/stableOrder.ts`: an active one (working, or an event in
  the last 3 min) keeps its slot; quiet ones and newcomers settle into sorted order around it.
- Status owns colour; agent type uses label + icon. The user can change status colours, accent, buttons and background (ADR 0036): use `st-<status> st-ink/-pill/-dot/…` and `--obs-accent*` from `main.css`, never a written-out colour. Only exception: the project name badge (Crew, List) is filled with the project's colour, `projects.color` (chosen, or an automatic distinct hue given on first sight) else the palette file (`server/utils/palette.ts`), via `projectBadge()` in `app/utils/projectColor.ts` (ADR 0024, owner's request 2026-12-22). Charts: single series uses `--viz-series-1`.
- Look: minimalist and boxy. `--ui-radius` is 0.1667rem so Nuxt UI's `rounded-md` is 4px; panels are `.obs-card`
  (4px, no shadow). Shared pieces in `main.css`: `.obs-page-title`, `.obs-panel-head`, `.obs-seg`, `.obs-table`, `.obs-dot`.
  Secondary controls go in a Filter popover or behind a "show more" row, not in the toolbar.
  Exception (ADR 0026, owner's request 2026-12-23): the chat (conversation, message box, its menus) follows Claude Desktop's rounder, quieter look.

## 10. Gotchas already hit

- Transcripts are read on hook events (Stop, SubagentStop, throttled PostToolUse) and a 30 s sweep, not a file watcher
  (a habit from the Docker days, when file-change events did not reach the container).
- **Transcript paths are host paths** (`C:\Users\…\.claude\projects\…`). `toLocalPath()` normalises backslashes; it can
  still map `HOST_CLAUDE_DIR/projects` → `CLAUDE_PROJECTS_DIR` when both are set (not needed on the host).
- **Project id = lowercased, forward-slash `cwd`** (Windows paths are case-insensitive; on Linux not lowercased, `folderKey()`). Any key or comparison by folder or file path (caches, preview tokens, "is it inside") goes through `folderKey()` too (on the page: `foldCase()`, `app/utils/system.ts`), never `.toLowerCase()`. Project
  pages use `?id=` because ids contain slashes and colons. Exception: Claude Desktop's Code tab with no folder picked
  works in a new `…/Claude-Data/<app>/scratch-workspaces/…/scratch-<date>-<id>` folder each time; all of them are one
  project "Claude Desktop (scratch)" (`projectRoot()` in reducer.ts; older rows moved at start by `groupScratchProjects()`,
  their per-folder project rows hidden). The session's own folder is `sessions.cwd`: resume, Continue in New Chat and
  Open terminal use it.
- **better-sqlite3 v13 ships prebuilt binaries** → no compiler needed on Windows.
  It is a Nitro external so the binary is copied into `.output`.
- **Icons picked at runtime** (status, agent type: names built in code, not written in a template) must be listed in
  `nuxt.config.ts` `icon.clientBundle.icons`; `scan: true` finds names written in templates, and
  `fallbackToApi: false` keeps it offline. Add a runtime-picked name to the list by hand.
- **Chrome allows 6 connections per host over HTTP/1.1** and a page kept in the back/forward cache holds its
  `/api/stream` open. Without the `pagehide`/`pageshow` close-and-reconnect in `app/plugins/live.client.ts`, the 6th full
  page load hung ~45 s with empty data. Opening 6+ dashboard tabs at once would still hit the same limit.
- **Crew robots**: a working subagent's activity comes from its current tool (`activity()` in CrewView.vue); reduced motion
  shows a still pose.
- **Never `npx nuxt build` into `.output` while the live dashboard runs**: it fails with EPERM on the locked sqlite `.node`
  after deleting most of `.output`, and the running server then 500s on routes it hadn't loaded (2026-12-19). Build beside
  it: `OBSERVER_BUILD_DIR=<TEMP>/… npx nuxt build` (or Settings → Rebuild and restart to deploy).
- **The dashboard window is a separate Edge profile** (`scripts/desk.mjs` `--user-data-dir`, so closing it stops the
  desk). Links opened inside it are signed in nowhere (sites ask for a login again), and Edge's own "Open in
  Microsoft Edge" uses that profile too. `app/plugins/external-links.client.ts` sends every external http(s) link click
  to `POST /api/open-url` (requireDashboardOrigin, http/https only) → `explorer.exe <url>` → the default browser.
  A window still open on that profile takes a new one over and the new browser process exits at once: the launcher
  closes its window whenever it stops, and on macOS/Linux closes one an earlier start left before opening (`closeLeftWindow`).
- A modal opened from another modal needs a higher z than z-50 (later portal wins): the folder Allow popup is z-60.
- `add` is an SQLite keyword — don't use it as a column alias.
- Reka/Nuxt UI `USelect` items can't have an empty-string value → use `'all'` sentinels.
- Hooks on Windows run in Git Bash if installed, else PowerShell; the installer writes
  `node "C:/Users/<you>/.the-observer/hook.mjs"`, which works in both.
- Out-of-order events (e.g. drained from the spool) are applied but don't change status
  (`stale` check in the reducer).
- Claude Code itself (the string is in `claude.exe`) runs `claude` (Haiku, prompt "Reply") in `%TEMP%\claude-limits-*` to probe
  usage limits; each run is a real session that sat in "Your turn". Sessions in the system temp folder are
  kept off the live board, Live activity, notifications and Projects (`isBackgroundProject` in views.ts);
  History and Analytics still include them because their tokens are real.
- Claude Code in the IDE puts blocks such as `<browser_instruction>` (Claude in Chrome setup) in front of the typed prompt;
  `stripInjected()` in the Claude adapter removes them so they don't show as the user's words.
- Ordinary Claude Desktop chats (where artifacts are made) fire no hooks and keep no local transcript: they
  can't be shown. Only the Desktop **Code** tab reports.

## 11. Roadmap / not built yet

What is verified, not yet verified and not built: [history](docs/explanation/history.md#verified-and-not-yet-verified).
