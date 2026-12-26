# Privacy and security

Crewdeck sees every prompt, tool call and file path of every agent on the machine. It can also start Claude Code,
answer its permission requests and read and save local files. This page explains what it keeps, what it refuses to
keep, and how it stops other programs from using it to control Claude.

## Threat model

One user, one machine, nothing to type. The attackers we care about are:

- **Other people and programs on this machine** that reach the port. Stopped by the hook token (`x-observer-token`) for
  events and by the dashboard's key for everything else; the hook in turn sends nothing to a program that only poses as
  Crewdeck ([ADR 0034](decisions/0034-the-dashboard-has-a-key-and-the-hook-checks-the-server.md)). Programs that run as
  you can read Crewdeck's files, so they are not stopped by this. The launcher sends the key only right after the server has
  proved that it holds it, and stops when it never does.
  Two gaps remain, both only on a computer with several accounts. Another account that takes the port in the two seconds of a
  restart could receive the cookie of an open window. And on Windows every account may change a folder made directly on
  `C:\`, so Crewdeck belongs in your user folder; the install file says so when it is not.
- **Text that Claude passes on** (a web page, a file, a repository's own words). It is shown as text: see
  [What a repository or a text can't do](#what-a-repository-or-a-text-cant-do).
- **Websites open in the same browser** calling the API (cross-site requests, DNS rebinding). Stopped by binding to
  `127.0.0.1` and by the origin guards below. No other website can show Crewdeck in a frame either.
- **Leaks through stored data.** Reduced by masking, by never storing file contents, and by retention. The panel's conversation reads Claude's tool calls from the transcript on demand and keeps it out of the database; Read results show as a line count; Write/Edit show as a masked diff of what changed (first 300 lines), or as sizes only when Settings → Data → Show code changes is off.

Other people on the network can't reach the port: the server listens on `127.0.0.1` only, however it is started
([loopback.ts](../../server/plugins/loopback.ts); `OBSERVER_ALLOW_NETWORK=1` turns that off).

## What goes out

Crewdeck itself makes one kind of request to the internet by itself: `git fetch` in its own folder, 10 s after the start and once a
day, to see whether there is a newer version. The host of the repository sees what it sees of any `git fetch` (the IP
address, and the account if Git is signed in); nothing about sessions is in it. Settings → Data → Check for updates turns
it off. An update is installed only on a click, because it runs new code on this machine, and also downloads packages from
the npm registry ([ADR 0033](decisions/0033-update-button-checks-by-itself-installs-on-a-click.md)). A release bundle
has no Git: it asks GitHub's releases API (`api.github.com`, no account) instead, and Update downloads the release's
archive from `github.com`, checked against its SHA-256 file before anything changes
([ADR 0041](decisions/0041-release-bundles-with-their-own-node.md)). Claude Code makes its own requests, as it does
without Crewdeck.

Opening the Crew theme window asks GitHub (`api.github.com`, at most once in 10 minutes) for the stars of the listed and installed
themes. GitHub sees the IP address and the names of those themes.

A click on Install or Update of a Crew theme (the robot button in the top bar) downloads that theme from GitHub (`api.github.com` and
`raw.githubusercontent.com`). GitHub sees the IP address and which theme; nothing is sent about you or your sessions. A theme is
data, checked before it is kept, and nothing in it can run ([ADR 0037](decisions/0037-crew-themes-are-data-from-github.md)). The 3D reader never
gets the maker's file: it gets a new one, built from only the fields Crewdeck knows, each of them checked, and checked again each time it
is loaded. A theme that freezes the page twice in a row is replaced by the robots
([ADR 0039](decisions/0039-a-crew-theme-is-rebuilt-before-it-is-read.md)).

## Guards on the API

| Guard | Check | Why |
|---|---|---|
| `requireHookToken` | header equals `OBSERVER_TOKEN` | only the installed hook may post events |
| `requireDashboardOrigin` | loopback `Host`, `Origin` equal to `http://<Host>` | a cross-site POST has a different Origin; a DNS-rebinding page has a non-loopback Host |
| `requireDashboardRead` | loopback `Host`, `Sec-Fetch-Site` same-origin or none | what the dashboard shows is private; no other site may embed or fetch it |

Every endpoint that changes what Claude does or touches the machine uses `requireDashboardOrigin`: approve, reply,
stop, pause, attachments, limits refresh, rebuild and update, every Desk chat action (start, send, interrupt, model / effort / mode,
`/btw`, close), the folder dialog, adding and hiding projects, saving a file, opening a session in the IDE or a
terminal, and the test notification. Every endpoint that only reads uses `requireDashboardRead`; `npm test` fails when a
GET route has no guard. Keep that rule on any new endpoint. Full list: [http-api.md](../reference/http-api.md).

Settings, project rename and session dismiss use the same origin guard: settings include the "approve / reply from
the browser" switches, so a DNS-rebinding page must not be able to turn them on.

## What is stored, and how

- Every stored string goes through [mask.ts](../../server/utils/mask.ts): API keys, tokens, passwords, private keys
  and credentials in URLs are replaced, and so is every field whose name says it is a secret. One exception: a queued dashboard reply (`sessions.reply_text`) is kept as
  typed until delivered, because the hook hands it to Claude word for word. Its copy in the conversation is masked.
- File contents are never stored. Write/Edit input and tool results (`content`, `old_string`, `new_string`,
  `originalFile`, ...) become their size; `structuredPatch` becomes "[N diff hunks]". An early version leaked file
  bodies from tool **results**; fixed in b2eec44.
- Prompt storage can be turned off (`storePrompts`).
- Retention deletes events, messages and reply files after `retentionDays` (default 30), and the full hook data after 3 days.
- Backups ([backup.ts](../../server/utils/backup.ts)) are copies of the whole database, so they hold masked prompts and replies that retention has
  since deleted from the database itself, until the copy goes too. They stay in the data folder unless another folder is chosen; one that syncs sends them to that service, and Settings says so.
- Attachments are read on demand from their folders on the host, never copied into the database. `/api/files` accepts
  only `<root>/<folder>/<name>` and sends a sandbox CSP, so an attached SVG can't run script on the dashboard's origin.
- The conversation view reads the transcript on demand and masks what it sends; it is never stored.

## What a repository or a text can't do

Claude Code works in folders and with texts that others wrote. Looking at them in Crewdeck runs nothing of theirs:

- **Markdown.** Raw HTML is shown as text, links are limited to `http(s)` and `mailto`, and diagrams load no outside image
  ([markdownSafe.ts](../../app/utils/markdownSafe.ts)). Behind that, the page's content security policy
  ([pageCsp.ts](../../server/plugins/pageCsp.ts)) runs only Crewdeck's own scripts and loads nothing from another address.
- **Git.** A repository's config can name programs. The Git view, the search and the Gallery run `git` with the file
  monitor, hooks, filters, text converters, signature checks and lazy fetches switched off ([git.ts](../../server/utils/git.ts)).
- **Git and other computers.** A repository whose config, `.git` file or object list names a file on another computer is not
  opened by the Git view at all (`leadsOutside` in git.ts), because Windows would sign in there. Not covered: the same trick inside a submodule.
- **A `claude.cmd` in the folder.** Claude Code is started by its full path, never by name through a shell.
- **`auto` mode.** `permissions.defaultMode: "auto"` counts only in your own settings file, not in the folder's.
- **Paths to other computers** (`\\server\share`, also behind a link) are not opened, because Windows would sign in there.
- **Next-step buttons.** Their text is Claude's, so a leading `/` is taken off: a click never runs a command.

An HTML preview is the exception on purpose: a mockup may run its own script and load fonts or libraries from the web, in
a sandbox that can't reach Crewdeck.

## Chats the dashboard starts

A Desk chat is the user's own `claude` CLI, run by the server with the environment variable `OBSERVER_DESK=1`. The
hook sees it, reports the session with source "Desk", and leaves its permission requests to the server. There is no
Claude Code window for such a chat, so its approvals are always answered in the dashboard. They follow the same rule as
browser approval elsewhere: once only, never `updatedPermissions`.

The chat runs with Claude Code's own permission mode for that folder unless the user picks another
([ADR 0018](decisions/0018-desk-chats-follow-claude-code-defaults.md)). The server starts `claude.exe` directly,
never through a shell. Every value on the command line is checked first (model names against a strict pattern, modes and
efforts against fixed lists) and the folder goes in as the working directory, not as text. Crewdeck's own tokens are taken
out of the chat's environment ([childEnv.ts](../../server/utils/childEnv.ts)).

What the driver keeps is in memory only: the text Claude is streaming and `/btw` answers are masked there and vanish
with the process. Messages typed in the dashboard reach the database the normal way, masked, through the prompt hook.
See [ADR 0015](decisions/0015-new-chat-drives-headless-claude-code.md).

## Folder access

New Chat (also before it lists that folder's `/` commands) and Projects → Add project ask "Allow Claude Code to work in this
folder?" before using a folder that isn't a project yet; Allow adds it to Projects. This is a dashboard prompt only: Claude Code's own permission mode still decides
what it may do there. `POST /api/folders/pick` opens a Windows folder dialog on the host and `POST /api/projects` adds
the folder; both need the dashboard origin, so another website can't pop dialogs or add folders. The dialog runs
through PowerShell with no shell in between, the starting folder is passed in an environment variable, and only one
dialog can be open at a time.

Removing a project from the list only hides it; its sessions and history stay
([ADR 0017](decisions/0017-remove-project-hides-it.md)).

## Code panel

The code panel reads and saves files like an IDE, by the owner's choice: any absolute local path, raw contents (`.env`
included, not masked) shown on screen, and edits saved back. Nothing is stored: files are read per request.
Reading uses `requireDashboardRead` (another website can't fetch them), saving `requireDashboardOrigin` (another website
can't write). Network paths are refused, because opening `\\server\share` makes Windows send the user's credentials to
that server. WSL distros are the exception (`\\wsl.localhost\<distro>\…`, `\\wsl$\<distro>\…`): WSL serves them on this
machine, with no sign-in elsewhere. The check runs on the resolved path, so `..`, `\\?\` and `\\.\` forms can't reach
anything else. A save is refused (409) when the file changed on disk since it was opened, so Claude's edits aren't
overwritten by accident; Overwrite is an explicit choice. Files over 5 MB and binary files are not opened. See [ADR 0016](decisions/0016-code-panel-shows-local-files-raw.md).

Settings → Claude Code shows MCP server command lines and URLs and hook commands. They can hold keys, so they pass
through `maskTrim()` first, and nothing of it is stored. Turning an MCP server on or off in a Desk chat changes Claude
Code's own configuration for that folder, the same change `/mcp` makes, so that route needs the dashboard origin.

## Programs the server starts on the host

Two more features run programs on the machine, and both keep text from a session away from a command line:

- **macOS programs** ([mac.ts](../../server/utils/mac.ts)): `open` and `osascript` are started without a shell. Titles, folders
  and links are arguments, never part of an AppleScript's text.
- **Windows notifications** ([alerts.ts](../../server/utils/alerts.ts)) run PowerShell with a fixed script. The toast
  XML (session title, status text, project name, all from the database and so already masked) and its tag go in
  through environment variables, XML-escaped, so nothing from a session is ever parsed as PowerShell. Windows keeps
  the notifications in its notification centre until they are cleared, so that text stays visible there.
- **Jump to the session** ([open.ts](../../server/utils/open.ts)) opens the IDE or a terminal. Nothing typed in the
  browser reaches a command line: the folder comes from the database and goes in as the working directory (IDE,
  Command Prompt) or as one argument of `wt.exe` (no shell). Only folders on a local drive are opened, since a network
  folder would make Windows send the user's credentials. Resume checks the session id against a strict pattern and
  works only for an Ended session, so it never attaches a second Claude Code client to a live one. See
  [ADR 0020](decisions/0020-open-in-ide-antigravity-only.md).

## Browser approval limits

Approval from the browser is "once" only and never sends `updatedPermissions`. A compromised page could at worst
approve one pending request; it can't grant standing permissions. See
[ADR 0005](decisions/0005-browser-approval-once-with-origin-guard.md). The card shows the whole request, not masked, and only
what was shown can be approved ([ADR 0035](decisions/0035-an-approval-covers-what-was-shown.md)).
