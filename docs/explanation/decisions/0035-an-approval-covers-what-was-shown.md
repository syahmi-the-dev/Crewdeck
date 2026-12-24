# 0035. An approval covers what was shown

- **Status:** Accepted
- **Date:** 2026-12-25
- **Sources:** security audit of 2026-12-24, conversation of 2026-12-24; `server/utils/approvalInput.ts`,
  `server/api/approvals/[id]/`, `app/components/ApprovalPrompt.vue`, `ApprovalButtons.vue`, `app/composables/useTriage.ts`;
  `scripts/remoteApproval.test.mjs`

## Context

The approval card was drawn from the stored copy of the request: secrets masked, long texts cut, file contents replaced
by their size, and only the command, path or address shown. What runs is the original. A command could hide a part
behind something that looks like a secret (`API_TOKEN=$(…)`), after 2 000 characters, or in a field the card left out
(`dangerouslyDisableSandbox`, a file's new content), and "Approve once" in a list did not even show that much.

## Options considered

1. **Store the original.** Simple, but it breaks the rule that nothing is stored unmasked.
2. **Show the masked copy with a warning** where something is missing. You would approve something you can't read.
3. **Keep the original in memory until it is answered**, show that, and tie the answer to it.

## Decision

Option 3.

- `approvalInput.ts` keeps the original of each open request in memory. `GET /api/approvals/:id/input` gives it to the
  card with a hash. The live data and the database keep the masked copy.
- The card shows every field by name, unmasked, like Claude Code's own prompt. Characters that are invisible or turn the
  reading direction are written out. A tall request starts collapsed, and choosing Yes opens it.
- `POST /api/approvals/:id/decide` accepts "allow" only with that hash (`seen`).
- A list can approve only what fits its line: one plain command, path, address or pattern of at most 200 characters,
  nothing masked. It is shown in full above the buttons. Everything else gets a **Review** button that opens the card.
- A request that has just appeared takes no click or key for 0.6 s, so an answer meant for the one before can't hit it.

## Consequences

- A secret in a command is visible on the card while it waits. It is still masked everywhere else.
- After a server restart an open request of an IDE or terminal session can only be denied here, or answered in Claude
  Code. A New Chat's request is read again from the chat host and can be approved.
- Anything new that approves has to read the input first and send its hash.
