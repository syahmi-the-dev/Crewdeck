# How to test a change

Use this before you deploy or commit. Never point tests at the live Crewdeck on :4317, and never answer real
permission prompts while testing: use a throwaway server.

## Quick checks (every change)

1. Build: `npx nuxt build` must succeed. If it fails with `EPERM ... unlink` while the live dashboard runs, build into
   another folder instead (see [Build beside the live dashboard](#build-beside-the-live-dashboard)).
2. `npm test`, about 5 s, no server and no Claude calls. It runs `scripts/i18n.mjs` (texts in the code against the language files), `scripts/format.test.mjs` (the words for a run of tool calls), `scripts/robotMoves.test.mjs` (the 3D robots' moves), `scripts/crewTheme.test.mjs` (which Crew themes are refused, and the theme list's names), `scripts/chatText.test.mjs` (JSON laid out in the chat, the tips), `scripts/stableOrder.test.mjs` (board ordering
   rules) and `scripts/reducer.test.mjs`, which sends real hook payloads through the adapter and the reducer into a
   throwaway SQLite file and checks the statuses, subagents, tasks, approvals, masking, merged plan usage limits and files sent with a message. The timers are not
   covered there: step 3 checks them. When you change what an event does, add or update a case in
   `reducer.test.mjs`. `scripts/safety.test.mjs` holds what the security audit closed: Markdown, a hostile Git repository,
   network paths, masking, a guard on every GET route. When you render text, run `git` or add a route, add a case there.
3. Start a dev server (`npm run dev`, http://localhost:3000) and run the simulator with assertions:

   ```bash
   OBSERVER_URL=http://127.0.0.1:3000 node scripts/replay.mjs --check
   ```

   It checks statuses, tasks, masking, titles and the hidden temp-folder sessions. `npm run dev` reads `.env`, so
   after `install.cmd` the dev server wants the hook token: if the script gets 401, also set `OBSERVER_TOKEN` to the
   value in `.env`.
4. Open every page in light and dark mode. Both must be readable.

GitHub runs the tests, the link check, the theme list check and a build on every pull request and every push to `main`
([check.yml](../../.github/workflows/check.yml)).

## Full check (hook, approvals, replies, built server)

1. Build and start a throwaway server on port 4318 with its own data and spool folders (the simulator's transcripts
   are read at their paths):

   ```bash
   npx nuxt build
   PORT=4318 HOST=127.0.0.1 OBSERVER_DATA_DIR=<TEMP>/observer-data OBSERVER_SPOOL_DIR=<TEMP>/observer-spool node .output/server/index.mjs
   ```

   Replace `<TEMP>` with a scratch folder. While the live dashboard runs, use the build from the next section and
   start `<BUILD>/server/index.mjs` instead.

2. Run the tests against it:

   ```bash
   OBSERVER_URL=http://127.0.0.1:4318 node scripts/replay.mjs --check
   OBSERVER_URL=http://127.0.0.1:4318 node scripts/remoteApproval.test.mjs
   ```

   `remoteApproval.test.mjs` runs the real hook against the server: approvals, questions, the long wait, replies
   and the reply queue. It refuses to run against :4317, because it turns settings on.

3. Stop that server (only that process).

## Build beside the live dashboard

The running dashboard keeps `.output` locked (the better-sqlite3 `.node` file), so `npx nuxt build` cannot replace it.
Build into another folder:

1. Create a temporary `.nuxtrc` in the repository root with one line (forward slashes):

   ```
   nitro.output.dir=<BUILD>
   ```

   `<BUILD>` is a scratch folder, for example `<TEMP>/observer-build`.
2. Run `npx nuxt build`.
3. Delete `.nuxtrc` at once. It is not in `.gitignore`, and it would redirect every later build.
4. Start the build on the test port:

   ```bash
   PORT=4318 HOST=127.0.0.1 OBSERVER_DATA_DIR=<TEMP>/observer-data OBSERVER_SPOOL_DIR=<TEMP>/observer-spool node <BUILD>/server/index.mjs
   ```

The live dashboard picks up your change the next time `start.cmd` runs: it rebuilds when the source is newer than
`.output`.

## Test New Chat (Desk chats) end to end

[scripts/desk.test.mjs](../../scripts/desk.test.mjs) drives a real Claude Code chat from a throwaway server on :4319:
start, approval, Write, `/btw`, the context gauge, effort and model switches, Stop, Close and resume. It uses Haiku
and Sonnet for a few short turns, so **it costs a few cents**.

1. Make sure the hook is installed (`node hooks/install.mjs`) and `claude` is signed in. The chats the test starts
   report to :4319 (through `OBSERVER_URL`, or through this repository's `hooks/hook.mjs` when the installed hook is
   older); your installed hook settings and the live dashboard are left alone.
2. Build (`npx nuxt build`), then run:

   ```bash
   node scripts/desk.test.mjs
   ```

   While the live dashboard runs, build beside it (section above) and pass the build:
   `OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/desk.test.mjs`.
3. It ends with `desk test: OK`. On failure it prints the last part of the server log.

## Test a New Chat that can't start Claude Code

[scripts/dashboardKey.test.mjs](../../scripts/dashboardKey.test.mjs) checks the dashboard's key and the hook's check of the
server on its own server (:4324, no Claude, about 5 s): `OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/dashboardKey.test.mjs`.

[scripts/deskStart.test.mjs](../../scripts/deskStart.test.mjs) starts its own server on :4321 with no `claude` on
PATH and `CLAUDE_BIN` pointing at a file that doesn't exist yet. It checks that a chat shows "Retrying", that Close
then leaves it Failed with its prompt (also after a server restart), and that a chat whose `claude` appears during
the wait starts and answers. That last step uses one Haiku turn and costs about a cent.

1. Build beside the live dashboard (section above).
2. Run `OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/deskStart.test.mjs`. It ends with `deskStart.test: ok`.

## Test the Update button

[scripts/update.test.mjs](../../scripts/update.test.mjs) (`npm run test:update`, about 15 s, no network) clones a small
stand-in repository in a temp folder and updates it: a good version, new packages, a build that fails (old code and
packages come back), and the cases that block an update. Run it after a change to `scripts/setup.mjs` or
`server/utils/update.ts`. It does not cover the restart itself.

For a release bundle's update, [scripts/releaseUpdate.test.mjs](../../scripts/releaseUpdate.test.mjs)
(`npm run test:release`, a few seconds, no network) answers like GitHub's releases API from localhost and updates a
stand-in bundle: a good release, a wrong checksum (nothing changes), a hook installer that fails after the swap (the old
files come back), and versions that are refused. Run it after a change to `scripts/setup.mjs` (`updateRelease`) or
`scripts/release.mjs`. To see the whole thing with the restart, build a bundle (`node scripts/bundle.mjs`), serve a
newer copy of it from a small local server, and start the bundle with `CREWDECK_RELEASES_API` pointing there.

## Test that New Chats outlive a server restart

[scripts/deskHost.test.mjs](../../scripts/deskHost.test.mjs) runs its own chat host on :4322 and server on :4323. A
chat answers, the server is killed and started again, the same process is picked up and answers again, and an
approval asked before a restart is answered after it. A few Haiku turns, a few cents.

1. Build beside the live dashboard (section above). `OBSERVER_BUILD_DIR=<BUILD> npx nuxt build` does the same as
   the `.nuxtrc` file, without the file.
2. Run `OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/deskHost.test.mjs`. It ends with `deskHost.test: ok`.

## Test Remote Control's connection

[scripts/remoteControl.test.mjs](../../scripts/remoteControl.test.mjs) runs a server on :4326 and a stand-in for the chat
host on :4327 that plays Claude Code, so it costs nothing and can produce every case: connection lost and back, one
reconnect by itself, the Reconnect button, taken over elsewhere, Rewind, `/clear`, a server restart. It also checks that
a running New Chat stays on the board after a day. About 45 seconds, because it waits for the 20 second reconnect twice.

1. Build beside the live dashboard (section above).
2. Run `OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/remoteControl.test.mjs`. It ends with `remoteControl: ok`.

## Test Stop and Pause on a live turn

[scripts/stopPause.test.mjs](../../scripts/stopPause.test.mjs) checks Stop and Pause on a real Claude Code turn
started outside the dashboard, through the hook (not a Desk chat). It runs `claude -p` with Haiku on a task of 8
Read calls, one per message, in a temp folder, points the installed hook at a throwaway server on :4320 (through
`OBSERVER_URL`), and presses Stop (first run) or Pause (second run) after the first tool call. **It costs a few
cents.**

1. Install the hook with Stop: `node hooks/install.mjs --stop` (hook v12 or newer; the test checks that the installed
   hook follows `OBSERVER_URL` and that the `--gate` entry is in `~/.claude/settings.json`).
2. Build (`npx nuxt build`), then run:

   ```bash
   node scripts/stopPause.test.mjs
   ```

   While the live dashboard runs, build beside it and pass `OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs`.
3. It prints the statuses seen after each press and ends with `Stop and Pause work on a live turn.` Each run must end
   before all 8 files are read, with "Stopped from Crewdeck" or "Paused from Crewdeck" among the statuses.
   `claude -p` exits after one turn, so Ended follows at once.

## Check Windows notifications

In the dashboard, open Settings → Alerts and press **Send a test notification**. A notification from "Crewdeck"
appears in the corner of the screen; clicking it opens the dashboard. To see a real one, let a test session reach
Needs approval or Failed: a session the server first sees after it started gets reminders, not a notification for its
current status.

## Check a screen in a real browser

For a scripted browser check, install Playwright in its own scratch folder, so the repository's `package.json` stays
unchanged:

```bash
cd <TEMP>/observer-browser
npm i playwright
npx playwright install chromium
```

Write the check script in that folder and open `http://127.0.0.1:4318`. To see a test project in **Projects** or on the
Live board, create its folder outside the system temp folder: sessions and projects under `%TEMP%` (or `/tmp`) are
hidden there on purpose (`isBackgroundProject` in [views.ts](../../server/utils/views.ts); see
[ADR 0008](../explanation/decisions/0008-hide-temp-folder-probe-sessions.md)). Delete the folder when you are done.

## Check it worked

All commands exit 0. Then close the dashboard window and run `start.cmd` again (it rebuilds), and run
`node hooks/install.mjs` only if `hooks/hook.mjs` or `hooks/install.mjs` changed.

## Related

- [Tutorial: first run](../tutorials/01-first-run-with-simulated-sessions.md) · [lessons-learned.md](../explanation/lessons-learned.md)
