# docs-keeper changelog

Newest first. Each entry: version, date, author, what changed and why. See "Changing this skill" in
[SKILL.md](SKILL.md) for the versioning rules.

## 1.2.1 (2026-12-24), syahmi-the-dev

- The global copy is optional, so the skill never expects one in a contributor's home folder.

## 1.2.0 (2026-12-14), syahmi-the-dev

- One general skill for any stack: the global copy and project copies now have the same text and version. Everything
  specific to one project (reader, Change map) lives in that project's `docs/README.md`.
- Diataxis section rewritten around its compass (action/cognition × study/work) with a Do / Don't per kind; the
  "no mixed kinds" check now uses the Don't column.
- Create mode reads the project manifest and decides the reader first; `architecture.md` and `history.md` are part
  of the minimum set.
- The Observer's project copy moved from 1.0.0 to this version; its change map moved into its `docs/README.md`.

## 1.1.0 (2026-12-14), syahmi-the-dev

- Global copy in `~/.claude/skills/docs-keeper/`, made project-neutral so it can run in any repo.
- New rule "Project copy first": a project with its own `skills/docs-keeper/` uses that copy instead. Needed
  because a personal skill outranks a project skill of the same name in Claude Code.
- The change map moved from the skill into each project's `docs/README.md` ("## Change map"), since it is
  project-specific. Added to the index template.
- `check-links.mjs` checks the current folder (or a path argument) instead of its own location.

## 1.0.0 (2026-12-14), syahmi-the-dev

- First version, written for The Observer (its project copy stays at `skills/docs-keeper/` in that repo): Diataxis layout for `docs/` (tutorials, how-to, reference, explanation, decision records),
  Create / Update / Record-one-decision modes, the "Docs state" block that lets Update mode diff from the last
  checked commit, page templates, and `check-links.mjs` for broken relative links.
