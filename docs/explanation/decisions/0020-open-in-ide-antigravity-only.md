# 0020. "Open in IDE" supports only the Antigravity IDE, through a list other IDEs can join

- **Status:** Accepted
- **Date:** 2026-12-18; VS Code and Cursor added 2026-12-25 (owner's request, before the public release), not tried on a PC that has them
- **Sources:** owner's decision, conversation of 2026-12-18; uncommitted working tree of 2026-12-18;
  `server/utils/open.ts`, `server/api/sessions/[id]/open.post.ts`, `app/components/SessionInspector.vue`

## Context

From the dashboard the owner wanted to jump to where a session runs: its IDE window, a terminal in its folder, or a
terminal that resumes it. The server runs on the same machine, so it can start those programs. Most of the owner's
sessions run in the Antigravity IDE, a VS Code-style editor whose CLI opens a folder's window, or focuses it when it
is already open.

Resuming a session that is still open somewhere (even idle) would attach a second Claude Code client to the same
session.

## Options considered

1. **Detect and support every common IDE** (VS Code, Cursor, JetBrains, ...). Wider use, but paths, CLIs and
   behaviour the owner can't test.
2. **Support only the Antigravity IDE, behind a list of launchers.** One tested path; another IDE is one more entry.
3. **No IDE, only a terminal.** Simple, but loses the main use.

## Decision

Option 2, the owner's ruling on 2026-12-18: they only have the Antigravity IDE, and other IDEs are welcome as pull
requests that add a launcher to `IDE_LAUNCHERS` in `server/utils/open.ts` (name and full path of a VS Code-style CLI;
the first that exists wins). The terminal is Windows Terminal (a new tab in the folder), with the Command Prompt when
`wt.exe` is missing. Resume runs `claude --resume <id>` in such a terminal and is allowed only for an Ended session
(409 otherwise). The session panel's ⋯ menu offers Open in IDE (not for Desk chats), Open terminal here, and Resume
in terminal (Ended sessions only).

## Consequences

- Without the Antigravity IDE, Open in IDE answers 422 with the path it looked for.
- Only folders on a local drive open (no network paths, which would send Windows credentials); Windows Terminal can't
  take a folder whose path contains `;`.
- The folder comes from the database and goes in as a working directory or one argument without a shell, so nothing
  typed in the browser reaches a command line. The endpoint uses `requireDashboardOrigin`.
- Adding an IDE: [add-an-ide-launcher.md](../../how-to/add-an-ide-launcher.md).
