# Project skills

Skills are instructions for Claude Code (and other agents) that live with the code, so every contributor's
agent follows the same steps. Each skill is a folder here with a `SKILL.md` and a `CHANGELOG.md`.

| Skill | Version | What it does |
|---|---|---|
| [docs-keeper](docs-keeper/SKILL.md) | 1.2.1 | Creates and updates [docs/](../docs/README.md) with the Diataxis framework and decision records |

docs-keeper is a general skill, not tied to this project's stack. You can also copy its
folder to `~/.claude/skills/docs-keeper/` to use it in other projects. Facts about Crewdeck (who the docs
are for, which pages describe which code) are in [docs/README.md](../docs/README.md), not in the skill. When you
change docs-keeper, keep it general, and update your global copy if you have one.

## How Claude Code finds them

Claude Code loads project skills from `.claude/skills/<name>/SKILL.md`. Each skill there is a short loader that
points to the real skill in this folder, so the skill itself is easy to find, review and version. Run it with
`/docs-keeper` in Claude Code, or ask "update the docs".

## Changing a skill

1. Edit the files in `skills/<name>/`.
2. Bump `version` in its `SKILL.md` frontmatter (semver: patch = wording or fix, minor = new rule or feature,
   major = changes the output's layout).
3. Add an entry at the top of its `CHANGELOG.md`: version, date, your name, what changed and why.
4. If the `description` changed, copy it into the loader in `.claude/skills/<name>/SKILL.md`.
5. Update the version in the table above.

## Adding a skill

Create `skills/<name>/SKILL.md` (frontmatter: `name`, `version`, `description`), a `CHANGELOG.md` starting at
`1.0.0`, and a loader `.claude/skills/<name>/SKILL.md` like the docs-keeper one. Add a row to the table above.
