# History

How Crewdeck (called The Observer until 2026-12-24) grew, commit by commit, so you can see why the code looks the way it does. The commit ids
belong to the original private repository.

## The question that started it

Can one dashboard show every Claude agent across several Antigravity workspaces and what each is doing, and does
reporting status cost many tokens? Claude Code hooks answered both: they run outside the model, so reporting is free
and doesn't depend on the agent remembering. See [ADR 0001](decisions/0001-hooks-not-mcp-reporting.md).

The owner's first mock-up (AI-generated) was changed in several ways: invented agent roles,
progress percentages and "Blocked"/"Paused" statuses were removed because no hook signal supports them. See
[ADR 0003](decisions/0003-status-model-from-hook-signals.md).

## Timeline

| Date | Commit | What changed |
|---|---|---|
| 2026-12-08 | 59277a8 | First version: hooks, reducer, SQLite, live board, inspector, history, analytics. |
| 2026-12-08 | aead3bc | Board keeps active cards in place (stable order). |
| 2026-12-08 | 209e8fe | Claude Code's own session title on cards. |
| 2026-12-08 | b2eec44 | Privacy fix: file contents from tool results no longer stored. |
| 2026-12-08 | 83f2688 | Subagents without SubagentStop no longer stay "working". |
| 2026-12-08 | 65d692d, 5691680, e936cc9 | Approve or deny from the browser (opt-in); all subagents shown, finished ones dimmed. |
| 2026-12-09 | 3b924c2, fe2e304, 1c2db71, 7ad555f | Answer Claude's questions (AskUserQuestion) from the browser. |
| 2026-12-09 | 67cdd99 | Last exchange rendered like the chat; clearer read-only approvals. |
| 2026-12-09 | 7f7c38a | Reply from the browser, reply queue, conversation view, 1-hour approval wait. |
| 2026-12-09 | 2e93121 | UI redesign: top navbar, list + detail, boxy look. Temp-folder probe sessions hidden. Vue Flow removed. |
| 2026-12-10 | 9b698f6 | Dismiss on rows, instant greyed reply, working status in the chat. |
| 2026-12-10 | 93ab4a9 | Attachments in the conversation and on replies; subagent model and effort. |
| 2026-12-12 | d5fcda2 | Antigravity agents (agy CLI, IDE, desktop) as a second runtime. Stop from the dashboard (opt-in). |
| 2026-12-14 | 9f91e54 | Crew view with Lottie robots (default Live view); subagent actions in activity. |
| 2026-12-14 | 5ee7719 | Plan usage limits in the navbar; five-price cost estimate; agy UI polish. |
| 2026-12-14 | 492057f | Explain why a notification-only approval prompt is read-only. |

## Project colours (2026-12-22)

Each project's name badge on the board (Crew, List) can have a colour, chosen on Projects or taken from the
palette file by folder name, else given a distinct automatic colour ([ADR 0024](decisions/0024-project-colour-on-the-name-badge.md)).

## Pinned sessions (2026-12-22)

A pin on each card (Crew footer; List row corner) keeps a session first on the Live board, in a
"Pinned" group at the top of the List, and on the board while Idle. Pins are kept per browser.

## The Observer Desk

This repo began on 2026-12-17 as a separate "Observer Desk" MVP: a small server that ran `claude -p` in stream-JSON
mode and drew its own board from the stream (f87d7fb to 1e73efe). The same day it was replaced by a copy of The
Observer's working tree (2bf0808), which already had Pause all, the conversation view and the Crew board. From then on
the Desk was built as The Observer plus New Chat. The older Docker version lives on in its own repo. Why New Chat
kept the hook-driven board: [ADR 0015](decisions/0015-new-chat-drives-headless-claude-code.md).

| Date | Commit | What changed |
|---|---|---|
| 2026-12-17 | 2bf0808 | Copy of The Observer as the base of the Desk. |
| 2026-12-17 | f5b09c7 | Claude Code only: Antigravity agents adapter removed ([ADR 0014](decisions/0014-claude-code-only.md)). Docker removed: runs on the host ([ADR 0013](decisions/0013-run-on-the-windows-host.md)). |
| 2026-12-17 | 87cffe4 | New Chat: start and drive headless Claude Code from the dashboard (approvals, interrupt, model and mode over stdio). `start.cmd` opens it in its own window. |
| 2026-12-17 | 3b9a24d | Conversation drawn like Claude Code (thinking, tool calls, diffs, Mermaid), `/` command picker, Add project with a folder dialog, chat bubbles; ended Desk chats resume on send. |
| 2026-12-17 | c3f9240 | Context window gauge, skills named mid-message, thinking display setting. |
| 2026-12-17 | 61c023d | Fix: `start.cmd` rebuilds when the source is newer than the build. |
| 2026-12-17 | d43d270 | Fix: a Desk chat whose process died mid-turn no longer stays "working". |
| 2026-12-17 | e6cd80f | `/btw` side questions, answered without stopping the turn. |
| 2026-12-17 | 1db663f | Fix: files sent from a chat show as attachments; a queued message stays until Claude takes it. |
| 2026-12-17 | 6ad406a, 6f88e19 | Code panel: syntax colours, highlighted lines, folder tree, saving with a stale-file check ([ADR 0016](decisions/0016-code-panel-shows-local-files-raw.md)). Session activity and kept reply drafts in the inspector. |
| 2026-12-17 | 04a328d, 337da00, ccb095d, 2b5e58d | Active session on Crew; Code button; WSL paths and drive roots open; the code panel floats full height above the session panel. |
| 2026-12-17 | 8d6235f | New Chat starts in Claude Code's own default permission mode ([ADR 0018](decisions/0018-desk-chats-follow-claude-code-defaults.md)). |
| 2026-12-18 | 30ee814, 0092855 | Model dropdowns show versions and effort dropdowns the real default effort, from Claude Code's own answers. |
| 2026-12-18 | a8f200e | Projects: New chat per row; remove from the list hides a project, with Undo ([ADR 0017](decisions/0017-remove-project-hides-it.md)). |
| 2026-12-18 | 442a012 | Desk chats get `--chrome` when Claude in Chrome is on by default. |
| 2026-12-18 | 8c22256, 38ce5a8, 92ed11a | Docs brought up to date with the Desk (ADRs 0013 to 0018); origin guard on settings, project rename and dismiss; README rewritten. |
| 2026-12-18 | cf0a971 | Windows notifications from the server with reminders ([ADR 0019](decisions/0019-windows-toasts-from-the-server.md)); "(n)" count in the page title and waiting time on cards and rows; keyboard triage on Live (`j`/`k`, `Enter`, `r`, `a`/`d`); open a session in the Antigravity IDE or a terminal, or resume an ended one ([ADR 0020](decisions/0020-open-in-ide-antigravity-only.md)); solid status-colour fill behind the captain robot (owner's request); live Stop/Pause test; MIT license. |
| 2026-12-18 | 6851543, 66bf417 | Settings → Claude Code: read-only plugins, skills, MCP servers, agents and hooks per folder ([ADR 0021](decisions/0021-claude-code-inventory-read-only.md)). Desk chats get an MCP servers popover: status, on/off, reconnect. |
| 2026-12-18 | d93ac37, 9012974 | Code panel gets a left rail (Files / Git). Git mode lists the current branch's last 30 commits and uncommitted changes; selecting one or several shows the files changed across them as one combined diff, like a merge request, and a file opens read-only with added and removed lines marked. Thin scrollbars. |
| 2026-12-18 | 1ffb681, 5b429a1, 55f081d, 01b98c6, 88bae14 | Code panel: Markdown files open rendered with a "Show code" switch; Git view gets a commit-count setting, the file's own line numbers and previous/next change buttons; Settings → Claude Code descriptions expand on click. |
| 2026-12-18 | 46dc33f | Desk chats: Stop one subagent from its row (`stop_task`). Fix: a turn end superseded a background subagent's open approval, so it could not be answered and a duplicate came from the Notification hook. |
| 2026-12-19 | f54ac4e | New Chat survives a Claude Code update: the driver finds `claude.exe` itself, retries a start while Claude Code is missing, and stores a final failure as Failed ([ADR 0022](decisions/0022-desk-start-finds-claude-and-retries.md)). Fix: Projects → Add project hung because the folder "Allow" popup opened behind it. |
| 2026-12-19 | uncommitted | Session panel: scrolled up in the conversation, the Current task header shows your prompt that the part on screen answers, with a link back to the current task. |
| 2026-12-19 | uncommitted | Code panel Git view faster: the repository root is remembered, git calls run in parallel, and results between two commits are cached (a file's diff 296 → 69 ms, 2 ms when opened again). Loaders on the commit list, the changed files and the editor; with fast clicks only the newest file opens. |
| 2026-12-19 | uncommitted | New Chats run on a separate chat host and outlive server restarts; Settings → General → Rebuild and restart builds beside the running app and swaps it in, about 2 s offline ([ADR 0023](decisions/0023-chat-host-outlives-server-restarts.md)). |
| 2026-12-20 | committed | Session panel: the side column (Subagents, Usage, Activity) is as tall as the chat and scrolls inside. |
| 2026-12-20 | committed | Artifacts: the code panel shows HTML (clickable mockups, links between pages work), SVG, images, video and PDF rendered, sandboxed under `/preview/<token>/…`. New navbar **Gallery** panel (built like the code panel): files Claude wrote or edited, by session, project or all, opened large or in their Windows app. Plan approvals (ExitPlanMode) show the plan rendered with "start building" / "keep planning". History search also finds words in the stored conversation and shows the matching line. |
| 2026-12-20 | committed | Settings → Shortcuts (this browser): code panel, gallery and New chat keys can be changed. Code panel: Go to file (Ctrl+P, fuzzy, from `git ls-files`), Go to symbol (Ctrl+Shift+O: functions, classes, headings found by pattern), Find in file (Ctrl+F). Live toolbar: Gallery sits next to Code, the state tabs are centred. The editor's own keys (CodeMirror: Ctrl+D, Ctrl+/, Alt+↑…) can be moved or switched off there too. |
| 2026-12-20 | committed | Renamed from "The Observer Desk" (TOD) to **The Observer**; the Docker version is retired. Its history imported with `scripts/importOld.mjs` (dry run by default, backup first, adds only). Data folder `%LOCALAPPDATA%\the-observer` (moved from `the-observer-desk` at the next start). |
| 2026-12-20 | committed | Code panel **Search in files** (Ctrl+Shift+F, third rail button): text or regex across the folder (`git grep`, ignored files left out), case and whole-word toggles, results by file, a click opens the line. Gallery also lists files a script made (Bash/PowerShell) when the command or its output names them and they changed during that call. |
| 2026-12-20 | uncommitted | Claude Desktop scratch folders (Code tab with no folder) are one project, "Claude Desktop (scratch)"; each session keeps its own folder for resume. |
| 2026-12-20 | uncommitted | Session ⋯ → **Memory files** (CLAUDE.md, rules, auto memory) open in the code panel. New Chat **templates**. Gallery also finds files a script made in a git repo through `git status`. Settings → Claude Code: own skills, agents and hook files open in the code panel; **Skill usage** tab (unused skills and their token cost). Remote Control comes back on when a chat resumes. Analytics: tokens per project per week, most expensive sessions, models used. Code panel **tabs** (Alt+PageDown/PageUp, Alt+W) and **replace in files**. Settings → Claude Code → **Permissions** (read-only). New Chat **own git worktree** option; the session panel shows the worktree's branch. New Chat **Rewind** on your messages: restore the files Claude changed since and/or fork the conversation before it. **Session tabs** above the session panel. |
| 2026-12-20 | committed | New Chat follows `/clear` to its new session, `/resume` (and ⋯ → Continue in New Chat) switches a chat to an earlier session of the folder from any source, `/rename` and Rename (double-click the title) set a title Claude's own titles no longer replace; `/mcp` opens the MCP list. |
| 2026-12-20 | committed | New Chat **Remote Control** (phone button or `/remote-control`): the same session also in the Claude app, like the IDE's command (control `remote_control`); an approval answered on the phone closes here as "elsewhere". Badges by the reply box for Remote Control and Claude in Chrome. MCP popover laid out like `/mcp`. Attached images, videos and PDFs can be viewed before sending. |
| 2026-12-23 | committed | **3D files** in the Gallery (Blender work): `.glb`/`.gltf` in a viewer you can turn, `.blend`/`.fbx` open in their app ([ADR 0025](decisions/0025-three-js-viewer-for-gltf.md)); files a script writes to a folder your message names are found. Conversation: pictures Claude saw show as thumbnails, Claude Desktop's plan as a checklist. Remote Control shows on the board cards. Fixed: garbled characters in the conversation since 3de5d1c. |
| 2026-12-23 | committed | Conversation, like Claude Desktop: under a final reply (on hover) copy, **fork** into a New Chat (any session), **pin as chapter** with a menu at the top right, read aloud (local voices only) and ask beside the chat; Desktop's **next-step card** with one-click answers. Fixed: Desktop's plan also moves on by step numbers. |
| 2026-12-23 | committed | **Chat laid out like Claude Desktop** ([ADR 0026](decisions/0026-chat-laid-out-like-claude-desktop.md)): rounded message box with a + menu and one Send/Stop button, below it folder, permission mode, model with effort (older models too) and a context gauge that lists what fills the window; Claude's text plain, tool runs in words, one-line code blocks compact. The terminal look stays in Settings → Chat look. |
| 2026-12-23 | committed | **Next-step card in New Chats** ([ADR 0027](decisions/0027-next-step-card-through-a-small-mcp-tool.md)): when only you can go on (install something, check, confirm), Claude ends with a question and one-click answers. Answered questions stay in the conversation as question and answer, with all options on a click. |
| 2026-12-23 | committed | Fixed: messages sent to a New Chat while Claude waited on a subagent arrived only when the subagent ended or you pressed Stop. The subagent now moves to the background and keeps working, and Claude answers at once. |
| 2026-12-23 | committed | **3D Crew robots** ([ADR 0028](decisions/0028-3d-crew-robots-from-one-renderer.md)): jointed arms, a lit face and 2 to 4 moves per status that change by themselves. The flat robots stay: Settings → General → Crew robots. Your turn is now fuchsia, no longer close to the amber of Needs approval. |
| 2026-12-23 | committed | The 3D Crew robots redrawn as **solid versions of the flat ones** ([ADR 0029](decisions/0029-3d-robots-keep-the-flat-ones-character.md)): cartoon shading with ink outlines, rubber arms, a head on a spring, and 3 new moves per status, each a small gag. |
| 2026-12-23 | committed | **Round subagent robots** ([ADR 0030](decisions/0030-round-subagent-robots-in-the-status-colours.md)) with two shiny eyes and feelers; at least five moves per status, all shown before one repeats (running has more: a golden-haired power-up, mad typing, a saw); a working subagent shows as Thinking or Running, in the main agent's colours. |
| 2026-12-24 | committed | Fixed: a New Chat's open question or approval closed when another tool call of the same step ended. It now stays until its own call ends. |
| 2026-12-24 | committed | Fixed: an idle terminal's old status line no longer lowers the plan usage %; the navbar % follows new readings every minute. |
| 2026-12-24 | committed | **Files in New chat**: the Attach button, paste, or a drag onto the dialog adds files to the first message. Files can also be dragged onto the conversation of the session panel. Fixed: after a free limit reset an idle terminal's old reading no longer puts the old weekly % back. |
| 2026-12-24 | committed | The **flat Crew robots are removed** with their setting ([ADR 0031](decisions/0031-only-the-3d-crew-robots.md)): only the 3D ones stay. |
| 2026-12-24 | committed | Thinking, Running and Completed no longer look alike: yellow-green, blue-green and dark green. |
| 2026-12-24 | committed | Renamed from "The Observer" to **Crewdeck**, with a new logo (a robot on a deck). Folders and settings keep their internal names (`~/.the-observer`, `OBSERVER_*`). |
| 2026-12-24 | committed | **Update button** ([ADR 0033](decisions/0033-update-button-checks-by-itself-installs-on-a-click.md)): Crewdeck looks for a newer version once a day (can be turned off) and installs it on a click while it keeps running; a failed step puts the old version back. |
| 2026-12-24 | committed | Approval prompt: a tall command or plan starts collapsed (**Show all of it**), and the options and Submit stay in view whatever the window's height. |
| 2026-12-25 | committed | **Security audit fixed**: the dashboard signs its browser in and the hook checks the server ([ADR 0034](decisions/0034-the-dashboard-has-a-key-and-the-hook-checks-the-server.md)); the approval card shows the whole request ([ADR 0035](decisions/0035-an-approval-covers-what-was-shown.md)); texts, diagrams and repositories can't run anything ([privacy and security](privacy-and-security.md#what-a-repository-or-a-text-cant-do)). |
| 2026-12-25 | committed | The **Graph view is removed** (Live and the project page): Crew shows the same sessions and subagents. An old `?view=graph` link opens Crew. |
| 2026-12-25 | committed | **Own colours** (Settings → Colours, [ADR 0036](decisions/0036-own-colours-as-a-style-sheet-over-the-defaults.md)): background, accent, main buttons, and the fill and border of every robot status. A session that failed on a plan limit shows as **Rate limited**. |
| 2026-12-25 | committed | **Crew themes** (the robot button in the top bar, [ADR 0037](decisions/0037-crew-themes-are-data-from-github.md)): characters made by others in place of the robots, installed from the theme list, a GitHub address or a folder; main agents and subagents can use different ones, or Random. The most starred themes on GitHub come first. Themes in the list: Cat, Mad Goose and Smooth Agent, each in its own repository. |
| 2026-12-25 | committed | **Chat**: code blocks have colours and JSON is laid out (in Claude's text, tool results and your own messages); tips above the message box name commands worth knowing. |
| 2026-12-25 | committed | **Languages** (Settings → General, [ADR 0038](decisions/0038-languages-with-the-english-text-as-the-key.md)): Bahasa Indonesia, Bahasa Melayu and Simplified Chinese. Everything the page itself writes; activity lines, Windows notifications and error messages come from the server and are English. |
| 2026-12-25 | committed | **Crew theme window**: a wide grid of cards with a search and a picture of each theme that is not installed (shipped in `public/crew-themes/`). Smooth Agent is the third theme in the list. |
| 2026-12-25 | committed | **Reset this section** in Settings ([settings](../reference/settings.md#reset)). |
| 2026-12-25 | committed | **Open in IDE** for VS Code and Cursor: the session's own IDE first; the hook tells them apart by the paths in `VSCODE_*`. Not tried on a PC that has them. |
| 2026-12-25 | committed | **Messages sent while Claude is busy** stay in the panel (several, after closing it, after a server restart) until Claude has read them. New Chats are told that the chat draws mermaid diagrams. |
| 2026-12-25 | committed | **Version 0.2.0**: the number and What's new (`CHANGELOG.md`) in Settings → General, offered once after an update. Activity lines, errors and desktop notifications in the chosen language ([ADR 0038](decisions/0038-languages-with-the-english-text-as-the-key.md)). |
| 2026-12-25 | committed | **Second security check** before going public: two reviewers read everything since the first audit. Fixed: the launcher could give the dashboard key to another program on the port, a theme's model could hold more than the check looked at (second description, instancing, shape keys, shader text in a material's name), nested JSON grew without end, a list could approve an MCP call with a hidden `description`, a repository's Git config could reach another computer, a theme list entry could name a commit of a fork. Each has a test except the launcher's, which was tried by hand. No secret, company name or personal address in the files or the history. |
| 2026-12-25 | committed | **Icon beside the clock** (Windows) with the number of chats that need you: a quiet sign for someone who has notifications off. A PowerShell child of the launcher, no new package. |
| 2026-12-25 | committed | **Usage warning**, **sounds** (own notes or the theme's files), and one notification per event: the owner had switched Windows' off because Windows, the browser and Crewdeck all told the same thing. |
| 2026-12-26 | committed | **Smaller database** ([ADR 0040](decisions/0040-raw-hook-data-in-its-own-table.md)): the hook data of events has its own table and is kept 3 days; the session panel no longer loads it. **Backup** of the database, when and where you choose (Settings → Data). Two packages of the build tools pinned to repaired versions. |
| 2026-12-26 | committed | **Checks on macOS and Linux too.** Running them there found a real bug: folders named in a prompt were recognised only as Windows paths, so on macOS and Linux files a script wrote into such a folder never showed (`promptFolders` now takes `/…` paths there). The update test's stand-in needed its executable file committed as such. |
| 2026-12-26 | committed | **macOS: Crewdeck no longer fails to start after a crash.** When the server or chat host stopped, the launcher left its window open; the next start's window was handed to it, its browser process exited at once, and the launcher read that as "Window closed" and stopped. The launcher now closes its window when it stops, and closes one left over before opening (macOS, Linux). Closing the window still always stops Crewdeck, however soon after it opened. |
| 2026-12-29 | committed | **Crew themes: three fixes.** With three tabs open a good theme was said to have stopped the page twice: each page now has its own mark and holds a lock of that name, so only a page that is gone counts ([ADR 0039](decisions/0039-a-crew-theme-is-rebuilt-before-it-is-read.md)). Two theme folders of the same name no longer replace each other. A status whose only animation plays once stays in its last pose; it started again every few seconds. |
| 2026-12-29 | committed | **Crew theme window:** each installed theme shows the day it was installed. Before, only the hover text of its badge had it. |
| 2026-12-29 | committed | **Security check for macOS.** Fixed: a repository's own `bin/claude` could be started when the PATH has a relative folder; a link to `/dev/zero` or a pipe in a folder stopped the server; reply files and backups could be read by other accounts; the usage check trusted a folder in a shared temp folder. See [privacy and security](privacy-and-security.md#what-a-repository-or-a-text-cant-do). |
| 2026-12-29 | committed | **Edit and Delete on a waiting message** (owner's request): Claude Code can take a queued message back (`cancel_async_message`), so a message sent while Claude works can be put back in the box or removed until Claude reads it. Queued replies of IDE and terminal sessions have the same two buttons in place of Cancel. |
| 2026-12-31 | committed | **Runs a chat starts itself are off Live** (owner's request): a New Chat that ran `claude -p` for its own tests filled the board with cards labelled Crewdeck. They are recorded as "Started by a chat", kept in History and Analytics only. See [hook events](../reference/hook-events.md#runs-a-chat-starts-itself). |

| 2026-12-30 | committed | **Office view** (basyrun's request, from their Hero HQ prototype): Live → Office puts each session at a desk in a 3D room, five desks to a floor, drawn by the chosen Crew characters. See [ADR 0044](decisions/0044-office-view-with-the-crew-characters.md). |

## Verified, and not yet verified

| Feature | State |
|---|---|
| Reply from the browser | Verified 2026-12-09 in Antigravity: woke an idle session; the reply arrives as a "Stop hook blocking error" system reminder, not a chat message. A session open before the installer ran also picked up the new entry. |
| Desk chats (New Chat) | Checked end to end against real Claude Code by `scripts/desk.test.mjs`. |
| Pause | Verified 2026-12-18 on a live hook-driven turn (`scripts/stopPause.test.mjs`, `claude -p` with Haiku): ended the turn after 1 of 8 Read calls, "Paused from The Observer". |
| Stop control | Verified 2026-12-18 the same way: ended the turn after 1 of 8 Read calls, "Stopped from The Observer". |
| Windows notifications | Built; checked 2026-12-18 on the owner's machine (test toast and a Needs approval toast found in Windows' notification history). How to check: [test-a-change.md](../how-to/test-a-change.md#check-windows-notifications). |
| Open in IDE / terminal / resume | Built (uncommitted) for the Antigravity IDE and Windows Terminal (Command Prompt fallback); checked 2026-12-18: "Open in IDE" opened the folder in the Antigravity IDE, and the endpoint's 400/403/404/409 refusals. Terminal and resume not yet seen. |
| Browser approval | Works in the IDE. Verified 2026-12-22 in a terminal too (Haiku 5.5, a question answered from the dashboard after 10 s, inside the 60 s a terminal session waits). Whether the terminal shows its own prompt while the hook waits is not yet verified. |
| Claude Desktop Code tab | Reports: seen 2026-12-23 (a Blender session: status, tools, tokens, plan, pictures). |
| First install on Windows | Checked 2026-12-25 from a fresh GitHub clone with an empty home folder (a space in its path) and an empty npm cache: install, start, a hook event on the board, uninstall. Not covered: the shortcuts, a PC without Node.js, signing in to Claude Code, someone else's PC. |
| Release bundles | 2026-12-26: a macOS arm64 bundle built, unpacked into a folder with a space in its path, installed with a throwaway home folder and no system Node.js on the `PATH`, started, and a hook event (run by the bundled Node.js) reached the board. Its update from a release: checked the same day against a stand-in GitHub on localhost (`scripts/releaseUpdate.test.mjs`, and a real bundle updated 0.3.0 → 0.3.1 from the dashboard's API: swap, restart, no reopen asked). An update cut short just before its end is undone at the next start: checked 2026-12-27 by the same test. The crashes a second review found (an unreadable journal, `scripts/` caught between two renames, a finished update never restarted, a cut inside the build swap): checked 2026-12-28 by the same test, the start file run for real on macOS (on Windows by CI). Signed releases and installing by itself (ADR 0042): the signature checks in `scripts/releaseUpdate.test.mjs`; signed on the owner's computer since review, not in the workflow (`scripts/sign-release.mjs`; its checks in the same test, the GitHub part not yet run); the release workflow and the automatic install not yet run. Not yet run: Windows (incl. the 8.3 hook path), Linux, macOS x64, a Mac other than the build machine. |
| Office view | Checked 2026-12-30 in headless Chrome against a test server with the replay sessions: light and dark, two floors, desk lights in the status colours, the robots and an installed theme (Sunforge) at the desks, a subagent in front. Not yet watched in a running Crewdeck window, with reduced motion, or without WebGL. |
| Linux | Written 2026-12-26 without a Linux desktop ([ADR 0043](decisions/0043-linux-through-freedesktop-tools.md)): app window, notifications, opening files, folders, terminal, IDE, folder dialog, menu entry. Checked 2026-12-26 in a Debian container (node:24-bookworm, arm64): a linux-arm64 bundle built, installed into a folder with a space with no system Node.js on the `PATH`, menu entry written, server started, a hook event (bundled Node.js) on the board, clear messages without notify-send and zenity/kdialog, uninstall removed hook and menu entry. Not yet seen on a Linux desktop: the window, notifications, terminal, IDE, folder dialog. The 2 reducer tests that fail on macOS fail there too (they pass on Windows CI). |
| macOS | Written 2026-12-24 without a Mac; ran on Linux with stand-ins for the macOS programs ([ADR 0032](decisions/0032-one-setup-script-windows-and-macos.md#consequences)). Run on real Macs with Apple silicon by contributors on 2026-12-26: 10 open sessions on the board with the right status (macOS 27, pull request #4); start, stop, quitting the window and a second start, with Chrome (pull request #3, from a release bundle); tests and build (#2, and on every pull request since). Not yet confirmed: notifications, the folder dialog, resume in Terminal, `Crewdeck.app`, a New Chat started from it, Intel Macs. |

## Not built yet

- An icon in the macOS menu bar (Windows has one beside the clock).
- One shared SSE stream across tabs (only needed with 6 or more dashboard tabs open).
- Open in IDE for IDEs other than the Antigravity IDE, VS Code and Cursor ([add a launcher](../how-to/add-an-ide-launcher.md)); VS Code and Cursor have not been tried on a PC that has them.
- A setting for the 12 h Failed to Idle timer (Dismiss covers it).
