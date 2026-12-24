# 0012. docs-keeper is one general skill; project facts live in docs/README.md

- **Status:** Accepted
- **Date:** 2026-12-14
- **Sources:** owner's request in a Claude Code session, 2026-12-14; docs-keeper changelog 1.1.0 and 1.2.0

## Context

docs-keeper 1.0.0 ([0011](0011-diataxis-docs-kept-by-a-skill.md)) was written for Crewdeck: it named Nuxt/Nitro,
a work log and a table of this repo's source paths. The owner wanted the same skill globally, for projects on any
stack. In Claude Code a personal (global) skill outranks a project skill of the same name, so two different texts
under one name would be confusing.

## Options considered

1. **Two skills: a general global one and an Observer-specific project one.** Two texts to keep in step, and the
   global one wins in this repo anyway.
2. **Only the global skill.** Other contributors don't have it, so they would lose the skill.
3. **One general skill, identical in both places**, with everything project-specific in the project's docs.

## Decision

Option 3. `skills/docs-keeper/` and `~/.claude/skills/docs-keeper/` hold the same files and version (1.2.0). Who the
docs are for goes in the opening paragraph of [docs/README.md](../../README.md), and which pages describe which code
goes in its "Change map".

## Consequences

- A change to the skill is made once, kept general, versioned, and copied to the other place.
- When run from the global copy in a project that has its own copy, the skill follows the project copy, so each
  project's docs record the version they were written with.
- The Change map must be kept up to date in `docs/README.md`; Update mode depends on it.
