# Run Crewdeck with simulated sessions

In this tutorial you will start Crewdeck on your machine, fill it with simulated agent sessions, and follow
one session from the Live board into its detail panel. You will not install any hook or touch your real Claude Code
settings. It takes about 15 minutes.

**You need:** Node 22.22.3+, 24.15+ or 26+, npm, and a clone of this repository.

## 1. Install the dependencies

In the repository folder, run:

```bash
npm install
```

The `postinstall` step runs `nuxt prepare`. Wait until it finishes without errors.

## 2. Start the development server

```bash
npm run dev
```

Open http://localhost:3000. You see an empty Live page: no agent has reported yet. The data is kept in `./data`,
not in your real Crewdeck.

## 3. Send simulated sessions

Open a second terminal in the same folder and run:

```bash
OBSERVER_URL=http://127.0.0.1:3000 node scripts/replay.mjs
```

On Windows PowerShell, set the variable first: `$env:OBSERVER_URL = "http://127.0.0.1:3000"`, then
`node scripts/replay.mjs`.

The script posts the same JSON that real Claude Code hooks send, for nine sessions in four projects. One of
them is a usage-limit probe in the temp folder, which the Live board hides. The
script also writes small fake transcripts to your temp folder so token counts and titles appear.

Watch the browser: sessions appear while the script runs. You don't need to reload.

## 4. Read the Live board

The Live page opens in the **Crew** view: one card per session, one robot per agent. Each robot's animation follows
its status.

1. Find the tabs at the top. They filter by state: Needs you, Working, and so on.
2. Find a session marked **Needs approval**. The simulation asked to run a `git push`.
3. Open the **Filter** popover and switch grouping between state and project.

## 5. Open one session

1. Click **List** in the Crew / List / Graph switch. On a window at least 1024 px wide, the list stays on the left.
2. Click a row. The session opens in a docked panel next to the list.
3. Look at **Overview**: the conversation (your messages in bubbles on the right, Claude's text plain), and a side column with the subagents
   (type and model), the token usage and this session's activity. The button next to **Current task** hides or shows
   that column.
4. Open the other tabs: **Timeline**, **Tool calls**, **Tasks** ("n of m"), **Files changed** and **Raw events**
   (the masked hook payloads).

In **Raw events**, find the Edit tool call on `CHANGELOG.md`. Its `old_string` and `new_string` are replaced by
their size. That is the privacy rule at work: Crewdeck never stores file contents.

## 6. Check the other pages

Open **History**, **Projects**, **Analytics** and **Approvals** from the navbar. Each is filled from the same
simulated events.

## What you did

You sent hook payloads to `/api/events`, exactly as the real hook does. The Claude Code adapter turned each one into
a normalised event, the reducer updated the SQLite state, and the Live page received each change over Server-Sent
Events. Read [architecture.md](../explanation/architecture.md) to see each step, and
[status-model.md](../reference/status-model.md) for what each status means.

**Next:** [Test a change](../how-to/test-a-change.md), or [install it for real](../how-to/install-and-run.md).
