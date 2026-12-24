# 0016. The code panel opens any local file raw, with guards

- **Status:** Accepted
- **Date:** 2026-12-17
- **Sources:** owner's choice, 2026-12-17 (CLAUDE.md §9); 6ad406a, 337da00; `server/utils/code.ts`

## Context

The conversation names files all the time: Read, Edit and Write lines, code spans, links. The owner wanted to click
one and see it, with the lines Claude touched highlighted, browse the session's folder, and fix a line by hand, like
an IDE beside the chat.

Everything else Crewdeck stores is masked, and file contents are never stored
([privacy-and-security.md](../privacy-and-security.md)). A code panel that masked secrets would show files that differ
from what is on disk, and saving would then write the masks back.

## Options considered

1. **Only files inside a known project folder, masked.** Safer on paper, but masked text can't be edited safely, and
   sessions often touch files outside their folder (home settings, sibling repos, WSL).
2. **Any absolute local path, shown raw, editable, never stored.** What an IDE does. The guards move to who may call
   the endpoints and which paths count as local.

## Decision

Option 2, the owner's choice. Any absolute local path can be read and saved; contents are shown as they are, `.env`
included, and never written to the database or logs. The guards:

- Reads need the dashboard's own page (`requireDashboardRead`), saves its origin (`requireDashboardOrigin`).
- Network paths are refused, because opening `\\server\share` makes Windows send the user's credentials to that
  server. WSL distros (`\\wsl.localhost\<distro>\`, `\\wsl$\<distro>\`) are allowed: WSL serves them on this machine.
  The check runs on the resolved path.
- A save is refused (409) when the file changed on disk since it was opened, so Claude's edits are not overwritten by
  accident. Overwriting is an explicit choice.
- Files over 5 MB and binary files are not opened.

## Consequences

- Secrets in local files can appear on screen. That is accepted: it is the owner's own machine and screen.
- Any local program that can reach `127.0.0.1` without a browser can read files through the panel's endpoints. It
  could read them directly anyway, so this adds no new reach.
- This is the one place where Crewdeck writes to the user's files. Any new endpoint that writes must keep the
  origin guard and the stale-file check.
