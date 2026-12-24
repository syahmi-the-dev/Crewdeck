# 0006. Reply from the browser through a Stop hook with asyncRewake

- **Status:** Accepted (experiment, off by default)
- **Date:** 2026-12-09
- **Sources:** 7f7c38a, 93ab4a9

## Context

The owner wanted to answer an idle session from the dashboard, not only approve tools. Hooks can't type into
Claude Code's chat. A Stop hook with `asyncRewake: true` that exits with code 2, however, wakes the session and
gives its stderr to the model.

## Options considered

1. **Write into Claude Code's chat history.** Not possible: hooks can only add context.
2. **A blocking Stop hook that waits for a reply.** Claude would look busy the whole time.
3. **A second, background Stop entry (`--wake`) that waits up to 1 hour and exits 2 when a reply arrives.**

## Decision

Option 3, behind the `replyFromBrowser` setting. Replies typed while Claude works are queued and delivered by the
next Stop. The server sets Thinking itself, since no UserPromptSubmit fires. Files are passed as host paths, and
`/skill` parts are rewritten into Skill-tool instructions, because a hook message can't expand `@file` or run a
slash command.

## Consequences

- Verified 2026-12-09: replies woke an idle session in Antigravity.
- Claude Code wraps the reply as a "not user input" notification. A reply works for questions and new tasks, but
  Claude asks for approvals to be typed in Claude Code. Treat a dashboard reply as an instruction, not an approval.
- A dashboard reply costs about 270 extra tokens versus typing it (about 250 are Claude Code's wrapper). Measured
  from two transcripts; the owner judged it worth it.
- (Removed with the Antigravity adapter.) Antigravity got a queue-only variant (inject before the next model call), since waking it would need a blocking
  hook.
