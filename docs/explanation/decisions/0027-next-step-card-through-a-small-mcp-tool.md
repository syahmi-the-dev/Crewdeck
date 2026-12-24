# 0027. New Chats get the next-step card through a small MCP tool of our own

- **Status:** Accepted
- **Date:** 2026-12-23
- **Sources:** owner's request, conversation of 2026-12-23; `scripts/nextStepMcp.mjs`, `nextStepArgs()` in
  `server/utils/desk.ts`; Claude Code 2.1.357 (newest that day) has no such card for `claude -p`

## Context

Claude Desktop ends a turn with a card when the next step is yours: a question and buttons that send an answer. It comes
from a tool (`wrap_up`) that only the desktop app gives Claude. Crewdeck already drew the card for Desktop sessions,
but a New Chat could never show one.

## Options considered

1. Ask Claude, in the system prompt, to end such replies with a marked block that Crewdeck turns into the card.
2. A tool named like Desktop's, so nothing else has to change.
3. A tool of our own, `mcp__observer__next_step`, from a stdio MCP server started with the chat.
4. The same tool answered by our server through the chat's control channel (an SDK MCP server).

## Decision

Option 3. The block of option 1 would show as raw text in the Claude app and the terminal. Option 2 uses a name Claude Code
treats specially, for reasons we do not control. Option 4 needs no extra process, but a call made while the server restarts
would wait for it.

The tool does nothing: Crewdeck reads the call from the transcript. It is always loaded (`alwaysLoad`), so Claude sees it
without a tool search, and allowed without asking, because it only shows buttons. One sentence in the appended system prompt
says when to use it.

This is not the status reporting that was rejected at the start of the project: Claude calls it at most once, at the end of a
turn that needs you, and Crewdeck's status does not depend on it.

## Consequences

- Some more tokens in every New Chat's context (the tool's description and one sentence), and one small Node process per chat.
- Only New Chats started or resumed after the change have it. Sessions in the IDE or a terminal do not.
- Claude decides when to show the card and can forget it.
