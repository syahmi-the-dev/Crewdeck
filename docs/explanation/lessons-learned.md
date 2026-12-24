# Lessons learned

Traps already hit while building Crewdeck, and what each taught. Read this before you debug something odd:
it may be one of these.

## Platform behaviour

- **Docker on Windows does not forward file-change events into containers.** A file watcher on the transcripts
  never fired. Transcripts are still read on hook events and by a 30 s sweep, though the app now runs on the host.
- **Transcript paths are host paths** (`C:\Users\...\.claude\projects\...`). In Docker, `toLocalPath()` mapped
  them to the container mount; on the host it only normalises backslashes.
- **Opening a network path makes Windows sign in to that server** with the user's credentials. The code panel refuses
  `\\server\share` paths, checked after resolving the path, but allows WSL distros (`\\wsl.localhost\...`,
  `\\wsl$\...`) and drives mapped onto them, which are served on this machine.
- **Windows paths are case-insensitive**, so a project id is the lowercased, forward-slash `cwd`. Project pages use
  `?id=` because ids contain slashes and colons.
- **Hooks on Windows run in Git Bash if installed, else PowerShell.** The installer writes
  `node "C:/Users/<you>/.the-observer/hook.mjs"`, which works in both.
- **Chrome allows 6 connections per host over HTTP/1.1.** A page in the back/forward cache kept its SSE stream open,
  and the 6th page load hung for about 45 s. Fixed by closing the stream on `pagehide`.

## Claude Code behaviour

- **Some subagents fire no SubagentStart/Stop** (web-fetch, `SubagentHandback`). They stayed "working" forever.
  Now the parent's Agent PostToolUse completes them, and a 10-minute timer is the safety net.
- **Claude Code probes usage limits** by running `claude` (Haiku, prompt "Reply") in `%TEMP%\claude-limits-*`. Each
  probe looked like a real session waiting for you. Sessions in the temp folder are now hidden from the live board.
  See [ADR 0008](decisions/0008-hide-temp-folder-probe-sessions.md).
- **IDE prompts carry injected blocks** such as `<browser_instruction>` in front of the typed text.
  `stripInjected()` removes them so they don't show as the user's words.
- **A status line repeats its own session's last reading.** An idle terminal kept sending an old plan usage %, too low, or
  too high after a free limit reset. Only a reading from the usage endpoint (`hook.mjs --limits`) is trusted as it is.
- **Claude runs tool calls in parallel.** A finished call says nothing about another call's open approval, so a New Chat's
  approval is tied to its own call.
- **A dashboard reply is "not user input"** to Claude. It works for tasks and questions, not for approvals.

## Headless Claude Code (Desk chats)

- **`claude` is a `.cmd` shim on Windows** that only runs the `claude.exe` beside it. Through a shell,
  `child.kill()` ends only the shell, and a missing `claude` raised no spawn error: the shell started, printed
  "'claude' is not recognized" on two lines and exited. The driver now starts `claude.exe` directly, and chats are
  still ended with `taskkill /T /F` ([ADR 0022](decisions/0022-desk-start-finds-claude-and-retries.md)).
- **An npm update removes Claude Code for a few minutes.** A chat started then failed silently on 2026-12-19. Starts
  that die before Claude Code prints anything are now retried, and a final failure is stored as Failed.
- **An interrupted turn fires no Stop hook**, so the driver reports its end from the stream's `result` line. A process
  that is killed or crashes mid-turn fires none either, and such a chat stayed "working" until d43d270: now the process
  exit ends the turn, and the server settles chats its previous run left working.
- **`claude -p` ignores some interactive settings.** It did not pick up Claude in Chrome's "Enabled by default", so the
  driver adds `--chrome` itself. New Chat once forced its own permission mode and so overrode the user's settings; it
  now reads Claude Code's own default ([ADR 0018](decisions/0018-desk-chats-follow-claude-code-defaults.md)).
- **Claude Code runs a slash command only at the start of a message.** A skill named later in the text gets an added
  "call the Skill tool" note, hidden again in the conversation view.
- **A message sent mid-turn is taken at Claude's next step**, not at once. The panel keeps the greyed copy until a user
  line arrives from then on, or it looked lost.
- **An old build kept running after source changes**, because `start.cmd` built only when no build existed. It now
  rebuilds when the source is newer than the build.

## Antigravity behaviour (adapter removed)

Kept for anyone who adds Antigravity again ([ADR 0014](decisions/0014-claude-code-only.md)).

- A PreToolUse hook that prints `{}` (no `decision`) **denies every tool**. The hook prints nothing for Antigravity.
- A tool denied by Antigravity's own permission check gets no PostToolUse, and a headless `agy -p` that aborts sends
  no Stop. The session stays "Running tool" until the timers move it.

## Build and tooling

- **better-sqlite3 v13 ships prebuilt binaries**, so no compiler is needed on Windows. In the Docker image a plain
  `npm install <pkg>` rebuilt it and failed, so packages were added with `--ignore-scripts` there.
- **Icons chosen at runtime** must be listed in `nuxt.config.ts` `icon.clientBundle.icons`, or they are missing
  offline (`fallbackToApi: false`).
- **Nuxt UI `USelect` items can't have an empty-string value**: use an `'all'` sentinel.
- **`add` is an SQLite keyword**: don't use it as a column alias.
- **Read the build output, not only `/api/health`.** In the Docker days a broken Dockerfile failed the image build
  while the old container kept running and stayed healthy.
- **Never run `npx nuxt build` into `.output` while the live dashboard runs.** On 2026-12-19 it failed with EPERM on
  the locked better-sqlite3 `.node` file, but only after deleting most of `.output`. The running server then answered
  500 on every route it had not loaded yet (Settings, Choose folder…), and Node keeps a failed import until the
  process ends, so only a restart fixed it. Build beside it ([test-a-change.md](../how-to/test-a-change.md)).
- **Editing through a Python heredoc mangled backslashes twice.** Use the editor tools for files with regexes or
  escapes.

## UI

- **Nothing may move under the pointer.** A preview that followed the hovered option changed height, moved the
  options, and looped. The preview now follows the picked option and reserves a minimum height.
- **A dialog opened from another dialog needs a higher z-index.** All Nuxt UI modals use z-50, so the one whose
  portal comes later in the page wins. The folder "Allow" popup is mounted once in the layout, before the page, so it
  opened behind Projects → Add project, and the Add button waited for it. That popup now uses z-60.
