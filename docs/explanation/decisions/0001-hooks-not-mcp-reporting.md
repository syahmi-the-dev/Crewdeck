# 0001. Report agent activity through Claude Code hooks, not an MCP tool

- **Status:** Accepted
- **Date:** 2026-12-08
- **Sources:** CLAUDE.md §2 (original brainstorm), 59277a8

## Context

The owner wanted one view of every Claude agent on the machine, and asked whether agents reporting their own
status would cost many tokens. Agents run in several Antigravity workspaces, the Claude Desktop Code tab and the
terminal.

## Options considered

1. **An MCP `report_status` tool the agent calls.** Costs about 100–300 tokens per call, plus the tool schema in
   every turn. Unreliable: the model must remember to call it, and it can't report a failure that ends its turn.
2. **Claude Code hooks.** Shell commands Claude Code runs on lifecycle events (prompt, tool, approval, subagent, turn
   finished, failure, session end). They run outside the model.
3. **Instructions in a global CLAUDE.md or Antigravity rule.** Costs tokens in every session, and still depends on
   the agent.

## Decision

Use hooks. One script, `hook.mjs`, is registered for every event and posts the raw payload to the server.
Hook knowledge is **not** put into global agent instructions.

## Consequences

- Reporting costs zero tokens and never depends on the agent cooperating.
- The dashboard can only show what hooks expose. Token counts are not in hook payloads, so they are read from
  transcripts. Statuses must be built from real hook signals ([0003](0003-status-model-from-hook-signals.md)).
- The hook must never break or slow Claude: async, short timeout, spool on failure, always exit 0.
- Ordinary Claude Desktop chats fire no hooks and can't be shown.
