# 0032. One setup script for Windows and macOS; no installer program

- **Status:** Accepted; the macOS part is not yet run on a real Mac. "No installer program" superseded by [0041](0041-release-bundles-with-their-own-node.md) (release bundles); the setup script stays
- **Date:** 2026-12-24
- **Sources:** owner's request, conversation of 2026-12-24; `scripts/setup.mjs`, `scripts/paths.mjs`, `server/utils/mac.ts`

## Context

Friends should get Crewdeck running from a clone without knowing Node.js. `install.cmd` stopped when something was
missing, updating and removing were lists of manual steps, and everything outside the server was Windows only.

## Options considered

1. An installer program (`.exe`, `.dmg`): needs a paid certificate on both systems, or shows a security warning; and its
   users need a terminal for Claude Code anyway.
2. A batch file and a shell script that each do all the work: every step written, and fixed, twice.
3. One Node script, with small `.cmd` and `.command` files that only make sure Node.js is there.

## Decision

Option 3. The small files check Node.js because the script needs it to run. Nothing is installed without a yes.
`update` and `uninstall` are actions of the same script.

On macOS, `Crewdeck.app` is a script the setup writes on that Mac, so it needs no signature. The server uses two macOS
programs, `open` and `osascript`, only through `server/utils/mac.ts`: no shell, and values are arguments, never part of
a script's text.

## Consequences

- There was no Mac to test on. The macOS code ran on Linux with `process.platform` set to `darwin` and stand-ins for
  `open`, `osascript`, Chrome and Homebrew: install, start, quit, crash message, uninstall and the arguments of each call.
  Not proven: that macOS accepts the AppleScript lines, `Crewdeck.app` and its icon, permission questions, and that a
  New Chat finds `claude` when started from the app.
- Different from Windows: closing the window does not quit a Mac browser, so Cmd+Q stops Crewdeck; and a notification
  cannot carry a link.
- `npm ci` instead of `npm install`: it never changes `package-lock.json`, which would block the next update.
