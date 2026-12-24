# 0022. A Desk chat finds `claude.exe` itself and retries a start while Claude Code is missing

- **Status:** Accepted
- **Date:** 2026-12-19
- **Sources:** incident of 2026-12-19 (handover note written that day, resolved by this change); `server/utils/desk.ts`
  (`claudeExe`, `spawnClaude`, `failStart`, `START_RETRY_S`); `scripts/deskStart.test.mjs`; Claude Code 2.1.353

## Context

On 2026-12-19 at 11:38 a New Chat never started. npm was updating Claude Code at the time (to 2.1.353; the new files
are stamped 11:43), and the update removes the `claude` command for a few minutes. The driver started `claude` through
a shell ([ADR 0015](0015-new-chat-drives-headless-claude-code.md)). The shell itself started, printed
"'claude' is not recognized…" and exited, so no spawn error fired. The first message went to the shell and was lost.
The error was kept only in memory, which a server restart wiped. The chat stayed in Your turn with no sign of a problem.

The npm `claude.cmd` shim does one thing: it runs `node_modules\@anthropic-ai\claude-code\bin\claude.exe` beside it.

## Options considered

1. **Keep the shell, only show the error.** The chat still fails during every update, and the message is lost.
2. **Find `claude.exe` and start it directly; retry a start that fails because Claude Code is missing or busy; store
   a final failure.**
3. **Pin or manage the Claude Code install from the dashboard.** This is out of scope: Crewdeck only observes and
   drives Claude Code. It does not install it.

## Decision

Option 2.

- `claudeExe()` looks for the program on each start. It tries `CLAUDE_BIN` first (used by tests), then `claude.exe`
  in each PATH folder, the npm package's `bin\claude.exe` next to each PATH folder and in `%APPDATA%\npm`, and the
  native installer's `~\.local\bin\claude.exe`. A found `.exe` starts without a shell, so arguments need no quoting.
  The shell `claude` is the last try. `probeClaude()` uses the same lookup.
- Sometimes the process ends before printing its first line, with an error that means the program is missing or
  busy (`is not recognized`, `ENOENT`, `EBUSY`, `EPERM`, `EACCES`, `UNKNOWN`). Then the start is tried again after
  5, 15, 30, 60 and 120 s. The panel shows "Claude Code could not start (…). Updating? Retrying in N s…". Messages
  sent during the wait go with the retried start.
- `failStart()` handles three cases: any other early failure, the last retry failing, and Close during the wait. It
  stores the unsent messages as prompts and a `turn.failed` "Claude Code did not start: …". The session is Failed in
  SQLite, so it outlasts a restart and raises the Windows alert. Sending again starts the chat under its id with
  `--session-id`, not `--resume`, because it never had a conversation.

## Consequences

- A chat started during a Claude Code update waits about 4 minutes at most, then shows Failed with the real reason.
- The retry schedule is fixed in code. An update slower than about 4 minutes still ends in Failed, and sending again
  then starts the chat.
- The process tree is still ended with `taskkill /T /F`, which works with or without a shell.
