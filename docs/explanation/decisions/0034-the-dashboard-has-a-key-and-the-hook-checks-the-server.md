# 0034. The dashboard has a key, and the hook checks that it talks to Crewdeck

- **Status:** Accepted
- **Date:** 2026-12-25
- **Sources:** security audit of 2026-12-24 and the owner's "fix all", conversation of 2026-12-24;
  `server/utils/dashboardKey.ts`, `server/middleware/dashboardKey.ts`, `server/api/hello.get.ts`, `scripts/desk.mjs`,
  `hooks/hook.mjs`; `scripts/dashboardKey.test.mjs`

## Context

Until now being on this computer was enough. The guards of [ADR 0005](0005-browser-approval-once-with-origin-guard.md)
stop websites, but a program can send any header it likes, so another person signed in to the same computer, or a
program in a sandbox that can reach `127.0.0.1`, could read every session and answer approvals. In the other direction
the hook trusted whatever answered on its port: while Crewdeck is closed another program can take that port, get the
hook token and every event, and answer "allow" to a permission request.

## Options considered

1. **Leave it**, as a tool for one user on one computer. Programs that run as you can read Crewdeck's files anyway.
2. **A password.** Something to remember and type, for a tool that opens with a double click.
3. **A key nobody sees**: the launcher makes it, the window signs itself in.
4. For the hook: HTTPS with a certificate of our own (much to install and renew), or a question only Crewdeck can answer.

## Decision

Option 3, and the question for the hook.

- **Key.** The launcher makes a random key once (`dashboard-key` beside the database) and gives it to the server in
  `OBSERVER_DASHBOARD_KEY`. A middleware refuses every request without the cookie made from it. Exceptions: the page's
  own scripts and icons, `GET /api/hello`, the five hook routes (they have the hook token) and `/preview/<token>/`.
- **Ticket.** A browser gets the cookie by opening `/?ticket=…`: random, for one use, valid for a minute (in a Windows
  alert a day). The launcher asks for one with the key; the window's address holds only the ticket, because start
  commands can be seen by others.
- **Another browser.** Settings → General → Open in my browser, or a click on a Windows alert. The cookie lasts 30 days.
- **Proof.** Before each request the hook sends a random number to `/api/hello`; the answer must be its HMAC with the
  hook token. Without that it sends nothing: the event goes to the spool, and Claude Code asks you itself. The launcher
  does the same with the key before it sends it.

## Consequences

- Typing `http://localhost:4317` into a browser that was not signed in shows a page that says how to open Crewdeck.
- Without the variable nothing is asked: `npm run dev`, the tests and a server started by hand work as before.
- Programs that run as you can still read the key file. This is not a protection against them.
- A cookie belongs to a host name, not a port: another local server on `127.0.0.1` opened in the same browser receives
  it. It is of no use outside this computer, and Crewdeck's own window opens nothing else.
- Each hook call makes one more request to this computer (about 1 to 3 ms). A hook from before version 13 still works.
- The launcher does not start Crewdeck without a hook token any more: run the install file first.
