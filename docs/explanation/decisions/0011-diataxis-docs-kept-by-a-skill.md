# 0011. Contributor docs follow Diataxis and are kept by the docs-keeper skill

- **Status:** Accepted
- **Date:** 2026-12-14
- **Sources:** owner's request in a Claude Code session, 2026-12-14

## Context

Knowledge about Crewdeck lived in `CLAUDE.md` (agent guide), a work log (one session's, not published), the
README and an external proposal doc. A new contributor had no path from "what is this" to "why was it built this
way". The owner wanted decisions and implementation recorded for other contributors.

## Options considered

1. **Grow the README or CLAUDE.md.** One long file mixes tutorials, reference and rationale; CLAUDE.md is also
   loaded into every agent session, so it costs tokens.
2. **A `docs/` folder organised by Diataxis** (tutorials, how-to guides, reference, explanation) with numbered
   decision records, written and updated by a project skill.

## Decision

Option 2. The skill lives in `skills/docs-keeper/` with a version and changelog, so changes to the rules are
tracked. A loader in `.claude/skills/docs-keeper/` lets Claude Code run it as `/docs-keeper`. `docs/README.md` ends
with a "Docs state" block naming the commit the docs were last checked against, so an update only reads what changed.

## Consequences

- `CLAUDE.md` stays the agent guide and the work log stays separate. The docs may repeat them but must not contradict
  them; the code wins.
- Accepted decisions are not rewritten; a reversal is a new record that supersedes the old one.
- Contributors who change the skill bump its version and add a changelog entry.
