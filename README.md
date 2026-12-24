# Crewdeck

[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Platform: Windows 10 or 11](https://img.shields.io/badge/platform-Windows-0078D4)](#requirements)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-5FA04E?logo=nodedotjs&logoColor=white)](#requirements)
[![Support me on Ko-fi](https://img.shields.io/badge/Ko--fi-Support_me-72a4f2?logo=kofi&logoColor=white)](https://ko-fi.com/G2X12D1B8W)

One window that shows every Claude Code session on your machine, what each one is doing, and which ones are waiting
for you.

## Why it exists

Working with Claude Code often means several sessions at once: one per project, sometimes several per project, spread
across IDE windows, terminals and tabs. Each session works on its own, and each one sometimes stops to wait for you:
to approve a command, to answer a question, or because it finished and needs the next step.

Keeping up with them becomes a chore. You switch windows and tabs to see who is done, read what changed, and allow
the next request. And when a session's tab is hidden, its request goes unnoticed: it sits on "Do you want to allow
this?" for an hour while you thought it was still working.

Crewdeck puts the whole crew on one board. Every session shows its status at a glance: working, needs
approval, your turn, failed. Approvals and finished turns come first in a **Needs you** queue, with a Windows
notification when one arrives and a reminder if it is still waiting, so no session is left hanging because its tab was
out of sight. From the same window
you can read the conversation, approve or deny, reply, stop a session, or start a new one.

![The crew board: one card per session, the robot's colour is its status](docs/images/crew-board.png)

## What you get

- **Crew board (Live).** One card per session, grouped by project, with a robot per agent (the session and its
  subagents) that shows what it is doing. Also a list view with a docked detail pane, and a graph view.
- **Needs you queue and alerts.** Approvals first, then failures, then finished turns. Each waiting card shows how
  long it has waited, and the tab title counts them ("(3) Live overview"). Windows notifications (on by default) for
  Needs approval and Failed, optionally for finished turns, with a reminder every 10 minutes (up to 3) while a session
  still waits; clicking one opens that session on the dashboard. Browser notifications are an alternative.
- **Keyboard triage.** On Live, `j`/`k` move through the sessions that need you, `Enter` opens one, `r` replies,
  `a`/`d` approve once or deny, `?` lists the keys.
- **Jump to the session.** From a session's ⋯ menu: open its folder in the IDE (Antigravity IDE for now; other IDEs
  welcome as a pull request, see `server/utils/open.ts`), open a terminal there, or resume an ended session in a
  terminal.
- **Session panel.** The conversation drawn like Claude Code (your messages, Claude's replies, tool calls with short
  results, diffs of code changes), the current task, "n of m tasks" from Claude's own task list, subagents, token
  usage and the session's activity.

  ![The session panel beside the board](docs/images/session-panel.png)
- **Approve or deny from the browser** (Settings, opt-in). Answer permission requests and Claude's multiple-choice
  questions without switching to the IDE. Approval is always "once"; Claude Code asks again next time.
- **Reply from the browser** (Settings, experiment). Send a message to an idle session from its panel.
- **Stop and Pause** (opt-in at install). Stop ends a session's work at its next tool call; Pause asks every agent to
  finish its current step, report and stop. **Pause all** in the navbar pauses every working session.
- **New chat.** Start Claude Code in any folder from the dashboard, with model, effort and permission mode. Attach
  files with the button, by pasting or by dragging them in. These chats
  are fully driven from the browser: messages, approvals, interrupt, switching model or mode mid-chat, `/` commands
  and skills, `/btw` side questions, a context-window gauge.
- **Code panel.** Click a file name in the conversation to open it beside the chat, with the changed lines
  highlighted; browse the session's folder and edit files.
- **Projects, History, Analytics.** Every folder Claude Code has worked in; past sessions with filters; tokens per day,
  per project and per model, tool failure rates, and how long agents waited for you. Plan usage limits (5-hour and
  weekly) in the navbar.

Reporting costs **zero tokens**: Claude Code's own hooks send each event (prompt, tool call, approval request,
subagent start and stop, turn finished, failure) to Crewdeck outside the model. Token counts come from Claude Code's
transcript files on disk.

```
Claude Code sessions (IDE, terminal, Desktop Code tab)
        │ hook events (zero tokens)
        ▼
Crewdeck  (on this machine, 127.0.0.1:4317)  ── SQLite, live stream ──▶  your browser / app window
        ▲
        │ stream-JSON over stdio
New chats started from the dashboard
```

## Requirements

| Need | Notes |
|---|---|
| Windows 10 or 11 | The scripts (`install.cmd`, `start.cmd`), the folder picker and the app window are Windows-only. The server itself is Node and may run elsewhere, but that is not tested. |
| Node.js 24.15+, 26+ or 22.22.3+ | On `PATH`, with npm. Odd versions (23, 25) are not supported by Nuxt. Tested with 24. |
| Git | To get the code, for the code panel's git view and for New chat's "Own git worktree". |
| Claude Code | The `claude` command on `PATH`, signed in. Any host works: the terminal, an IDE extension (VS Code, Antigravity, …) or the Claude Desktop Code tab. |
| Microsoft Edge | Optional. `start.cmd` opens Crewdeck in its own Edge app window; without Edge, open the URL in any browser. |
| Ports 4316 and 4317 free | New chats run on 4316; the hook reports to 4317. |
| About 0.5 GB of disk space | Packages and the build. No Docker, database server or Visual Studio needed. |

Not covered: ordinary Claude Desktop chats (they have no hooks) and other AI tools' agents.

## Install

1. **Install what is missing.** In PowerShell (skip what you have):

   ```powershell
   winget install OpenJS.NodeJS.LTS
   winget install Git.Git
   winget install Anthropic.ClaudeCode
   ```

   Open a **new** terminal, so the commands are found, and check them:

   ```powershell
   node -v
   git --version
   claude --version
   ```

2. **Sign in to Claude Code** once: run `claude`, follow the sign-in, then leave it with `/exit`.
3. **Get the code** (your own link to the repository) and open its folder:

   ```powershell
   git clone <repository-url> crewdeck
   cd crewdeck
   ```

4. **Run the setup**, once. It takes a minute or two:

   ```powershell
   .\install.cmd
   ```

5. **Start it**: `.\start.cmd`, or the "Crewdeck" shortcut on the desktop or in the Start menu.
6. **Check it**: start any Claude Code session; it appears on the board. http://localhost:4317/api/health answers `"ok":true`.

`install.cmd` checks for Node and `claude`, installs the packages, builds the app, adds the shortcuts and runs
`hooks/install.mjs`, which:

- copies `hooks/hook.mjs` to `~/.the-observer/` and writes `config.json` (the server URL and a random token);
- merges its hook entries into `~/.claude/settings.json` (a backup is kept; your own hooks are left alone);
- sets a status line that reports your plan usage, only if you have no status line of your own;
- writes `.env` in the repo (token, port), which the server reads at start-up.

It is safe to run again. Add `--stop` to enable Stop and Pause (`.\install.cmd --stop`); this makes the tool hook wait
for Crewdeck's answer, about 75 ms per tool call.

## Use

1. **Start Crewdeck:** `start.cmd`, or the "Crewdeck" shortcut. It builds when the code changed, starts the server
   and opens the window. Closing the window stops the server.
2. **Work as usual** in your IDEs and terminals. New Claude Code sessions appear on their first event; sessions that
   were already open appear on their next one.
3. **Watch the Needs you queue.** Click a card or row to open the session panel, read what happened, and answer.
4. **Optional, in Settings:**
   - *Alerts*: Windows notifications (on by default), also for finished turns, the reminder interval, and a test
     button. *Browser notifications* are a separate switch.
   - *Approve from the browser*, and *Wait until answered* (the hook waits up to an hour for your answer in IDE and
     Desktop sessions; the normal prompt still shows there, and the first answer wins).
   - *Reply from the browser* (experiment).
5. **Start a new chat** with **New chat** in the navbar (Ctrl+Shift+O): pick a folder, write the first message, choose
   model, effort and permission mode.

| Task | How |
|---|---|
| Start | `start.cmd` (`start.cmd --no-window` runs only the server and prints the URL) |
| Update after pulling changes | Close the window, run `install.cmd` again (new packages, the hook, a build), then `start.cmd` |
| Wipe all recorded data | Close the window, then delete `observer.db` in `%LOCALAPPDATA%\the-observer\data` |
| Remove the hooks | `node hooks/install.mjs --uninstall` |

### If something goes wrong

| Problem | Fix |
|---|---|
| "Node.js was not found" or "claude was not found" | Open a new terminal after installing; `node -v` and `claude --version` must work there. |
| "Port 4316 (the chat host) is in use" or "Port 4317 is in use" | Crewdeck is probably already running. Else close the program that uses the port. |
| `npm install` fails with `node-gyp` or "Could not find any Visual Studio installation" | The `.npmrc` file from the repository is missing: it skips a compile step that isn't needed. |
| The board stays empty | Send a message in a Claude Code session. Still empty: run `install.cmd` again, then restart that session. |

If Crewdeck is not running, the hook saves events to `~/.the-observer/spool.jsonl`, and Crewdeck reads them at its next start.
The hook never blocks or breaks Claude Code: it exits at once and always succeeds. (The only waits are the opt-in
ones: approve from the browser, and Stop/Pause.)

### Statuses

| Status | Meaning |
|---|---|
| Thinking / Running / Waiting on subagent | Claude is working |
| Needs approval | A tool call is waiting for your permission |
| Your turn | Claude finished its turn and waits for your next message |
| Failed | The turn ended on an API error (rate limit, auth, server, …) |
| Unresponsive | Marked working, but no event for 10 minutes and no tool running |
| Idle | Your turn for over 30 minutes (both timers are in Settings) |
| Ended | The session closed |

## Privacy

Everything stays on this machine; the server listens on `127.0.0.1` only. Secrets (API keys, tokens, passwords,
private keys, credentials in URLs) are masked before anything is stored. File contents from Claude's edits are never
stored (only their size; diffs shown in the conversation are read from Claude's transcript on demand, masked), and
prompt storage can be turned off. Endpoints that act on
Claude or change files only accept requests from the dashboard's own page. The code panel shows files raw (it can
open any local file you click) but never stores them. Details: [privacy and security](docs/explanation/privacy-and-security.md).

## Development and contributing

```bash
npm install
npm run dev                                               # http://localhost:3000, data in ./data
OBSERVER_URL=http://127.0.0.1:3000 node scripts/replay.mjs   # fill it with simulated sessions
```

Start with the [contributor docs](docs/README.md): a first-run tutorial, how-to guides, a full reference of the hook
events, HTTP API, database and settings, and the reasons behind each design choice.

```
app/                 Nuxt pages and components (Nuxt UI)
server/api/          Nitro routes: hook ingest, live stream, sessions, approvals, New chat (desk), code panel, …
server/adapters/     Claude Code hook payloads and transcripts → normalised events
server/utils/        state machine, views, masking, SQLite, New chat driver, code panel
server/plugins/      spool reader, status timers, token sweep, retention
shared/types.ts      types shared by server and pages
hooks/               hook.mjs + installer
```

## Support

If Crewdeck is useful to you, you can [support me on Ko-fi](https://ko-fi.com/G2X12D1B8W).

## License

[MIT](LICENSE). Not affiliated with Anthropic; "Claude" and "Claude Code" are Anthropic's names for its own products.
