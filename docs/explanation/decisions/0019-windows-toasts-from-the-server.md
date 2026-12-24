# 0019. Windows notifications come from the server, not only from the browser

- **Status:** Accepted
- **Date:** 2026-12-18
- **Sources:** uncommitted working tree of 2026-12-18; `server/utils/alerts.ts`, `publishSession()` in
  `server/utils/reducer.ts`, `server/plugins/observer.ts`, `server/api/alerts/test.post.ts`

## Context

The board exists so that no Claude Code session waits unnoticed. Until now the only alert was a browser notification
from the dashboard page (`app/plugins/live.client.ts`). That needs a dashboard page open, its permission granted, and
it is easy to miss: one notification, no reminder, and nothing at all once the tab is closed. A session could sit in
Needs approval for an hour.

The server runs on the same Windows machine as the user and already sees every status change.

## Options considered

1. **Browser notifications only.** No new code, but they depend on a page being open and allowed to notify, and they
   don't repeat.
2. **Server-side Windows toasts through PowerShell and WinRT.** The server shows a native notification on each status
   change, independent of any page. PowerShell's own registered app id lets it show toasts without installing a
   shortcut or a helper program.
3. **A tray app or native helper** (the tray badge on the roadmap). Its own icon and badge, but a second program to
   build, install and keep running.

## Decision

Option 2, on by default (`windowsAlerts`). `alertOnChange()` runs on every published session view: a toast when a
session moves to Needs approval (sticky, Windows' reminder scenario) or Failed, and to Your turn only when
`alertYourTurn` is on. `remindWaiting()` runs every 15 s and repeats the toast every `reminderMinutes` (default 10)
while the session still waits, at most 3 times. Clicking a toast opens the dashboard on that session. Toasts are
queued, one PowerShell at a time, and each session has one toast (tagged with its id) that the next replaces. Browser
notifications stay as a separate, browser-local switch.

## Consequences

- Alerts arrive while the dashboard window is minimised or hidden. They do not arrive once the `start.cmd` window is
  closed, because that stops the server (unless it runs with `--no-window`).
- Windows only: elsewhere `showToast()` does nothing and `POST /api/alerts/test` answers 501.
- Text from a session (title, status text, project name; already masked in the database) goes into the toast XML
  through environment variables, XML-escaped, never into the PowerShell script.
- The toasts borrow PowerShell's app id, so Windows lists them under Windows PowerShell; the text says "Crewdeck
  ".
- What was last seen is kept in memory: after a server restart the current status of each session is not news, only
  its reminders follow.
- With browser notifications also on, the user gets both; the Settings panel says so.
- Reminders follow the same rule as the first alert: Your turn is reminded only with `alertYourTurn`.
- Each toast starts a PowerShell process (killed after 15 s if it hangs); acceptable at the rate sessions change status.
