# How to update the docs

Use this after a change that contributors need to know about: behaviour, architecture, the hook, the API, the
database, settings, or a design decision.

## With Claude Code

1. Run `/docs-keeper` in Claude Code in this repository, or ask "update the docs".
2. The skill reads the "Docs state" block at the end of [docs/README.md](../README.md), diffs from that commit to
   `HEAD`, and updates only the pages the "Change map" in the same file lists for the changed files.
3. To record one decision, say "record this decision: ..." The skill writes a new decision record.
4. Review the changes like code.

## By hand

1. Find the kind of page from the question it answers: tutorial (teach me), how-to (how do I), reference (what
   exactly is), explanation (why). Rules and templates: [skills/docs-keeper/](../../skills/docs-keeper/SKILL.md).
2. Edit the page, or create one from the template and list it in [docs/README.md](../README.md).
3. For a new decision, add `docs/explanation/decisions/NNNN-title.md` and a row in its
   [README](../explanation/decisions/README.md). Never rewrite an accepted record: supersede it.
4. If you added a page for code the "Change map" doesn't cover, add a row to it.
5. Update the "Docs state" block: the commit you checked against.

## Tell the users: version and What's new

People see [CHANGELOG.md](../../CHANGELOG.md) in Settings → General → What's new, and are offered it once after an update that
changed the version. For a change they will notice:

1. Add a line to the newest entry in plain words: what they can do now, not how it is built. One bullet is one line.
2. If that version is already on GitHub, start a new entry instead and raise `version` in `package.json` with
   `npm version <new version> --no-git-tag-version`: the middle number for something new, the last one for repairs only.
   `npm test` checks that the two agree.

## Check it worked

```bash
node skills/docs-keeper/check-links.mjs
```

Exit 0 means every relative link resolves.

## Change the skill itself

See "Changing this skill" in [SKILL.md](../../skills/docs-keeper/SKILL.md). In short: keep it general (facts about
Crewdeck go in [docs/README.md](../README.md)), bump its version, add a changelog entry, and copy the changed
files to the global copy in `~/.claude/skills/docs-keeper/` if you have one.
