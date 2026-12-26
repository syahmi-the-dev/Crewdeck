# Hook and installer reference

Sources: [hook.mjs](../../hooks/hook.mjs) (current `VERSION = 13`, Claude Code only), [install.mjs](../../hooks/install.mjs).

## Setup files

| File (`.cmd` on Windows, `.command` on macOS) | Runs |
|---|---|
| `install` | Checks Node.js (offers winget or Homebrew), then `node scripts/setup.mjs install` |
| `update` | `node scripts/setup.mjs update`: `git pull --ff-only`, then `install` in a new process. With `--in-app=<commit>` (the dashboard's Update button): goes to that commit while the app runs, does only what changed, builds into `.output-next`, and puts the old version back when a step fails |
| `uninstall` | `node scripts/setup.mjs uninstall`: hook, this folder's shortcuts, and the history when you type `delete` |
| `start` | `node scripts/desk.mjs` |

Each file uses `runtime\node.exe` (macOS, Linux: `runtime/bin/node`) when that exists (a [release bundle](#release-bundles)), else `node` from the `PATH`.

[setup.mjs](../../scripts/setup.mjs) also has `check-node` (exit code 0 when the version works) and `--no-shortcut`. A
question gets "no" when there is no terminal to answer in. Per-system folders and browsers:
[paths.mjs](../../scripts/paths.mjs).

## install.mjs

| Command | Effect |
|---|---|
| `node hooks/install.mjs` | Install or update. Safe to run again. |
| `node hooks/install.mjs --stop` | Also allow Stop and Pause from the dashboard. Remembered in `config.json`. |
| `node hooks/install.mjs --no-stop` | Turn Stop off again. |
| `node hooks/install.mjs --uninstall` | Remove the hook entries and our status line. `~/.the-observer` stays. Does nothing when the hook reports to another copy (another port). |

What it writes:

| File | Content |
|---|---|
| `~/.the-observer/hook.mjs` | Copy of `hooks/hook.mjs`. |
| `~/.the-observer/config.json` | `url` (`http://127.0.0.1:<port>/api/events`), `token` (random, kept on re-runs), `stop` (true/false). |
| `~/.claude/settings.json` | One entry for each of the 15 hook events, plus a second Stop entry (`--wake`), merged in (your own hooks kept, backup written next to it). `statusLine` set to `hook.mjs --status` only if you have none. |
| `.env` (repo root) | `OBSERVER_TOKEN`, `OBSERVER_PORT` (kept on re-runs) and `TZ`; lines you added stay. `start.cmd` ([scripts/desk.mjs](../../scripts/desk.mjs)) passes each value not already in the environment to the server. |
| `~/.gemini/config/hooks.json` | Only cleaned, on install and uninstall: an old `"the-observer"` entry from earlier versions (Antigravity agents) is removed, backup kept. Other keys stay. |

Exit code 2: nothing changed, because the hook belongs to a copy on another port. On macOS each command starts with
`PATH="$PATH:<folder of node>"`, because an app started from the Dock may run hooks without `node` on its `PATH`.

In a [release bundle](#release-bundles) each command starts with the bundle's own Node.js instead of `node`: quoted on
macOS and Linux; on Windows unquoted (PowerShell would read a quoted first word as text), so a path with a space is
written as its short 8.3 name, and when Windows has none, `node` from the `PATH` is used with a warning.

`CLAUDE_CONFIG_DIR` and `OBSERVER_PORT` in the environment change where it writes and which port it uses.

### Hook entries in `settings.json`

| Event | Command | Options |
|---|---|---|
| PermissionRequest | `hook.mjs` | synchronous, `timeout: 3660` |
| PreToolUse | `hook.mjs --gate` when installed with `--stop`, else `hook.mjs` | `--gate`: synchronous, `timeout: 10`; else `async: true` |
| Stop | `hook.mjs`, then `hook.mjs --wake` | `async: true`; `--wake`: `asyncRewake: true`, `timeout: 3660` |
| Every other event | `hook.mjs` | `async: true` |

PreToolUse, PostToolUse, PostToolUseFailure and PermissionRequest have `matcher: '*'`. An entry counts as ours when its
command contains `.the-observer/hook.mjs`; re-running the installer replaces only those.

## hook.mjs modes

| Invocation | Used by | Behaviour |
|---|---|---|
| `node hook.mjs` | every hook entry | Reads the payload on stdin, adds `_observer` (`ts`, `runtime`, `source`, `entrypoint`, `v`), POSTs to `/api/events` (1.5 s timeout), spools to `spool.jsonl` if the server is down. Every request comes after a check that the server holds the same token (`GET /api/hello`, v13+, [ADR 0034](../explanation/decisions/0034-the-dashboard-has-a-key-and-the-hook-checks-the-server.md)); if not, that counts as down. Always exits 0. Waits only for PermissionRequest decisions. Starts `--limits` after a Stop, or when the reply says `refreshLimits`. In a Desk chat (`OBSERVER_DESK` set) it sends nothing for PermissionRequest: the Desk driver reports and answers those. |
| `node hook.mjs --gate` | PreToolUse with `--stop` | Sets `_observer.gate` and waits for the ingest reply (1 s fetch timeout). Prints `{"continue": false}` when Stop was pressed, or `hookSpecificOutput.additionalContext` (the tool still runs) when Pause was pressed (v11+). |
| `node hook.mjs --wake` | second Stop entry (`asyncRewake`) | Waits in the background up to 1 hour for a dashboard reply. Writes it to stderr and exits 2 to wake the session. |
| `node hook.mjs --status` | Claude Code status line | Prints "5h 63% · 7d 91%" and posts the limits. |
| `node hook.mjs --limits` | started detached after a Stop (at most every 3 min), or at once on `refreshLimits` | Asks a headless `claude -p` for per-model limits (`get_usage`, no model call). |

### Source detection

`_observer.source` comes from the environment Claude Code runs the hook in. The first match wins.

| Source | When |
|---|---|
| `Desk` | `OBSERVER_DESK` is set (a chat started by New Chat). |
| `Desktop` | `CLAUDE_CODE_ENTRYPOINT` contains `desktop`. |
| `Antigravity` | `TERM_PROGRAM` contains `antigravity`, any `ANTIGRAVITY*` variable is set, or a path in a `VSCODE_*` variable names it. |
| `Cursor` | `CURSOR_TRACE_ID` is set, or a path in a `VSCODE_*` variable has a `Cursor` folder. |
| `VS Code` | A path in a `VSCODE_*` variable names VS Code (`Microsoft VS Code`, `Visual Studio Code`, or a `Code` folder). |
| `Antigravity` | Another VS Code-style host that doesn't say which (`CLAUDE_CODE_ENTRYPOINT` contains `vscode` or `ide`, `VSCODE_PID`, `VSCODE_IPC_HOOK`, `VSCODE_IPC_HOOK_CLI`, `TERM_PROGRAM=vscode`). |
| `Terminal` | `CLAUDE_CODE_ENTRYPOINT` is `cli`, or `WT_SESSION` or `TERM_PROGRAM` is set. |
| the entrypoint, else `unknown` | Anything else. |

## Files in `~/.the-observer/`

| File | Meaning |
|---|---|
| `spool.jsonl` | Events the hook could not deliver. Drained by the server every 60 s and at start. Stops growing at 50 MB. |
| `replies/<id>/` | Files attached to dashboard replies and Desk chat messages. Deleted by retention. |
| `limits-at` | Stamp file that throttles `--limits`. |

## Release bundles

[scripts/bundle.mjs](../../scripts/bundle.mjs) ([ADR 0041](../explanation/decisions/0041-release-bundles-with-their-own-node.md))
makes `dist/crewdeck-<version>-<os>-<arch>/` and an archive beside it (`.zip` on Windows, `.tar.gz` elsewhere) with a
`.sha256` file. Run it on the system the bundle is for, after `npm ci`.

| Option | Effect |
|---|---|
| `--node=<x.y.z>` | Node.js version to include. Default: the one running the script. |
| `--out=<dir>` | Where to write. Default `dist/` (ignored by Git). |
| `--no-archive` | The folder only. |
| (signing) | Not done here: the release workflow runs [scripts/sign-release.mjs](../../scripts/sign-release.mjs) with the `CREWDECK_RELEASE_KEY` secret, which writes `<archive>.sig` and refuses a key that is not in `scripts/release.mjs` once that has keys. |
| `--repo=<owner/name>` | The GitHub repository its updates come from, written into `crewdeck-bundle.json`. Default: from the `origin` remote. |

| In the bundle | From |
|---|---|
| `.output/` | `nuxt build` straight into the bundle; source maps removed, only this system's better-sqlite3 binary kept |
| `scripts/` | `desk.mjs`, `deskHost.mjs`, `paths.mjs`, `release.mjs`, `setup.mjs`, `tray.mjs`, `tray.ps1`, `nextStepMcp.mjs` |
| `shared/remoteLink.ts` | Imported by `deskHost.mjs` |
| `hooks/` | `hook.mjs`, `install.mjs` |
| `public/` | `crewdeck.ico`, `crewdeck.icns` (shortcut icons) |
| `install`, `start`, `uninstall` | `.cmd` on Windows, `.command` elsewhere; no `update` |
| `runtime/` | The official Node.js binary and its LICENSE, checked against nodejs.org's `SHASUMS256.txt` |
| `crewdeck-bundle.json` | `version`, `os`, `arch`, `node`, `repo`, `commit`, `builtAt` |

On macOS a `.node` file without a valid signature gets an ad-hoc one (`codesign -s -`). Before archiving, the script runs
`setup.mjs check-node` with the bundled Node.js.

`crewdeck-bundle.json` switches on bundle mode:

| Where | In a bundle |
|---|---|
| `setup.mjs install` | No packages, no build (stops when `.output` is missing); steps are hook and shortcuts. `Crewdeck.app` starts the bundle's Node.js. |
| `setup.mjs update` | Without `--release`: stops (update from Settings, or download the new release). `--release=<x.y.z>` (the dashboard's Update button): gets that release from the GitHub repository in `crewdeck-bundle.json` ([scripts/release.mjs](../../scripts/release.mjs); `CREWDECK_RELEASES_API` replaces `https://api.github.com` in tests), downloads only from `github.com`, checks the archive against its `.sha256` and, once `scripts/release.mjs` has a release key, its `.sig` (Ed25519; unsigned or wrongly signed: refused, nothing changed), unpacks it into `.update-next`, then moves each changed file in (the old one to `.update-old`), puts the build in as `.output-next`, renames a changed Node.js to `node.old` before copying the new one, and runs the new hook installer. A failure before the swap changes nothing; after it, the old files come back. Changed files get the current time, unchanged ones the old one, so only a changed launcher asks for a reopen. |
| `hooks/install.mjs` | Hook command with the bundle's Node.js (see above). |
| `scripts/desk.mjs` | Never builds; stops when `.output` is missing. Deletes what an update left: `.update-next`, `.update-old`, `runtime/node.old`. |

## Environment variables

| Variable | Read by | Meaning |
|---|---|---|
| `OBSERVER_TOKEN` | server (from `.env`) | Token the hook must send. Unset = no check (the launcher then refuses to start). |
| `OBSERVER_DASHBOARD_KEY` | server (from the launcher, file `dashboard-key` in the data folder) | A browser needs a cookie made from it. Unset = no check. |
| `OBSERVER_ALLOW_NETWORK` | server | `1`: listen where `HOST` or `NITRO_HOST` says instead of on 127.0.0.1. |
| `OBSERVER_PORT` | installer, start script (from `.env`) | Port (default 4317). |
| `OBSERVER_DATA_DIR` | server | Where `observer.db` lives. Server default `./data`; the start script sets `%LOCALAPPDATA%\the-observer\data` (macOS: `~/Library/Application Support/the-observer/data`) when unset. |
| `OBSERVER_SPOOL_DIR` | server | Spool folder and `replies/` root. Default `~/.the-observer`. |
| `OBSERVER_HOOK_DIR` | server | Folder named in the file paths handed to Claude for reply and Desk attachments. Default `OBSERVER_SPOOL_DIR`, then `~/.the-observer`. |
| `OBSERVER_PROJECT_PALETTE` | server | JSON file whose `repos[]` have `name` (folder name) and `mermaid_color` (`#rrggbb`): a project's badge colour when none is chosen on Projects. Unset or missing file = no defaults. |
| `OBSERVER_UPLOADS_DIR` | server | Claude Code uploads folder. Default `<HOST_CLAUDE_DIR or ~/.claude>/uploads`. |
| `HOST_CLAUDE_DIR` + `CLAUDE_PROJECTS_DIR` | server | Map transcript paths to another folder (both needed). Not needed on the host. |
| `OBSERVER_DESK` | hook | Set to `1` by the Desk driver ([desk.ts](../../server/utils/desk.ts)) on the `claude` process it starts. |
| `OBSERVER_DESK_SETTINGS` | server | Tests only: a settings file passed to Desk chats as `--settings`. |
| `OBSERVER_URL` | hook | Overrides `url` from `config.json` (tests point the hook at a throwaway server). Only an address of this computer counts. |
| `CLAUDE_CONFIG_DIR` | installer | Claude Code's config folder. Default `~/.claude`. |
