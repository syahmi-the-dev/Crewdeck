# 0033. Crewdeck looks for updates by itself and installs them on a click

- **Status:** Accepted; installing by itself can be turned on since [0042](0042-updates-install-by-themselves-when-asked-signed.md)
- **Date:** 2026-12-24
- **Sources:** owner's request, conversation of 2026-12-24; `server/utils/update.ts`, `server/utils/restart.ts`,
  `scripts/setup.mjs` (`update --in-app`), `scripts/desk.mjs`, `app/components/UpdateButton.vue`, `ServerRestart.vue`;
  `scripts/update.test.mjs`

## Context

Updating meant closing Crewdeck and running the `update` file, and nothing said that there was something new. Friends
who installed it from a clone would stay on an old version.

## Options considered

1. **Keep the `update` file only.** Nothing to build; nobody knows when to run it.
2. **Update silently.** Always the newest version, but whatever is pushed (a mistake, or someone else's push from a
   stolen account) would run on every computer without anyone agreeing, and a restart could come in the middle of work.
3. **Look automatically, install on a click.**
4. For the install: a second copy of the steps in the server, or the setup script in a mode for a running app.

## Decision

Option 3, with the setup script doing the work.

- **The check** is `git fetch` in Crewdeck's folder, 10 s after the start and once a day. It runs only under the launcher
  and can be turned off (Settings → Data → Check for updates). Git is told never to ask for a sign-in.
- **The page** shows an Update button in the navbar; Settings → General → Updates lists the changes.
- **The install** is `node scripts/setup.mjs update --in-app=<commit>`: go to the commit the page showed (not one that
  came online since), then only what changed: packages, the build into `.output-next`, the hook. Then the restart of
  [ADR 0023](0023-chat-host-outlives-server-restarts.md): about 2 s offline, New Chats keep running.
- **A step that fails** puts the old code and packages back, and the running app was never touched. The hook is
  installed after the build (also in a first install), so a failed build never leaves a newer hook behind.
- **A folder someone works in** is left alone: with uncommitted changes or commits that are not online, there is no
  Update button, and Settings says why.

## Consequences

- The check is the one thing Crewdeck itself sends out: a normal Git request to the repository it was cloned from.
- A change to `scripts/desk.mjs`, `scripts/deskHost.mjs` or `scripts/paths.mjs` is not loaded by the restart. The server
  compares their change time with the launcher's start, and the page asks to close and open Crewdeck.
- If the window is closed during an update, the next start finishes it: the launcher rebuilds when the source is newer,
  and now installs the packages first when their install was cut short. A changed hook is not installed then: the server compares
  the installed `hook.mjs` with its own, and the page asks to run the install file again (added 2026-12-25; also after a `git pull` by hand).
- After a failed update the next start rebuilds once (about a minute), because the files that were put back are new.
- A private repository needs Git access on each computer. A copy that did not come from `git clone` can't update itself.
- The `update` file stays, for when Crewdeck does not start.
