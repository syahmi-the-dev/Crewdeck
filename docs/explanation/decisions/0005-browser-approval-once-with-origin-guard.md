# 0005. Browser approval is opt-in, "once" only, and origin-guarded

- **Status:** Accepted
- **Date:** 2026-12-08 (approval); 2026-12-09 (questions, 1-hour wait)
- **Sources:** 65d692d, 3b924c2, 7f7c38a

## Context

Approval prompts are the main reason an agent waits for its owner. Answering them from the dashboard saves a trip
to the right window. But an endpoint that approves tool calls is a way to make Claude run commands, so it must not
be callable by anything but the dashboard.

## Options considered

1. **Approve with `updatedPermissions`** ("always allow"): fewer prompts later, but the browser could widen Claude's
   permissions for good.
2. **Approve once only.** Each request is decided on its own.
3. **Guard with the hook token.** The browser would need the token, and any page could read it.
4. **Guard by origin.** Accept only a loopback `Host` and an `Origin` that matches it.

## Decision

Options 2 and 4. Approval is off by default (Settings). PermissionRequest is the one synchronous hook entry; the
hook polls for the decision and prints it, or nothing. `POST /api/approvals/:id/decide` uses
`requireDashboardOrigin`.

Later additions: AskUserQuestion answers go back as `updatedInput` (hooks older than v3 are never offered questions,
because they would drop the answers). IDE and Desktop sessions wait up to 1 hour ("wait until answered", default on);
Terminal sessions keep a short wait, because a terminal may hold its own prompt back while the hook waits
(not yet verified).

## Consequences

- The worst a hostile page could do, if it got past the guard, is approve one pending request.
- Every new endpoint that controls Claude must use the same guard.
- Never answer the owner's real prompts while testing: use the throwaway server on :4318.
- Prompts that arrive only as a Notification can't be answered from the browser; the UI says why.
