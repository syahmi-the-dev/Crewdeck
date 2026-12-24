---
name: docs-keeper
version: 1.2.1
description: Create and keep a project's contributor documentation in docs/, organised by the Diataxis framework (tutorials, how-to guides, reference, explanation) with decision records, for any stack. Use when the user runs /docs-keeper, asks to "create the docs", "update the docs", "record this decision", "write an ADR", or after a change to behaviour, architecture, APIs, the schema or settings that contributors need to learn about.
---

# docs-keeper

Keeps a project's `docs/` true to its code, so a new contributor can learn **what** the project does, **how** it is
built, and **why** each choice was made. Works for any language or stack: everything specific to one project is
written in that project's `docs/README.md`, never in this skill. Version: frontmatter above. History:
[CHANGELOG.md](CHANGELOG.md).

## Where this skill lives

The skill lives in the project; a global copy is optional. If you have both, keep the same text and version:

- **Global (optional):** `~/.claude/skills/docs-keeper/`, so every project on this machine can use it.
- **In a project:** `<project>/skills/docs-keeper/`, so contributors without the global copy get it too. A loader in
  `<project>/.claude/skills/docs-keeper/SKILL.md` points Claude Code to it.

When you run from the global copy and the project has its own `skills/docs-keeper/SKILL.md`, follow the project
copy: it is the version that project's docs were written with. Write that copy's version into the Docs state block.

## Diataxis

Diataxis (https://diataxis.fr/) sorts documentation by the reader's need. Two questions place every page:

|  | Reader is **studying** (acquiring skill) | Reader is **working** (applying skill) |
|---|---|---|
| Page is about **doing** (action) | Tutorial | How-to guide |
| Page is about **knowing** (cognition) | Explanation | Reference |

| Kind | Folder | Answers | Do | Don't |
|---|---|---|---|---|
| Tutorial | `docs/tutorials/` | "Teach me" | One guided path with a guaranteed result; concrete steps; show what the reader should see after each step | Offer choices, explain theory (link to it instead), assume knowledge |
| How-to guide | `docs/how-to/` | "How do I …?" | Start from a real goal; numbered steps; end when the goal is reached; say how to check it worked | Teach basics, describe every option, explain why at length |
| Reference | `docs/reference/` | "What exactly is …?" | Describe the machinery completely and neutrally; mirror the code's structure; tables; link the source file | Give steps, opinions or history |
| Explanation | `docs/explanation/` | "Why …?" | Context, design, trade-offs, alternatives, history; connect ideas; link ADRs | Give instructions or exhaustive lists |
| Decision record (ADR) | `docs/explanation/decisions/` | "Why was X chosen?" | One decision per file, numbered, with options and consequences | Rewrite it after it is accepted |

Decision records are a form of explanation, kept in their own folder because each records one decision at one date.

Every page is exactly one kind. If a page wants to be two, split it and link the parts. Typical splits: a tutorial
step that grows into theory (move the theory to explanation), a how-to that lists every flag (move the list to
reference), a reference page with "why" paragraphs (move them to explanation or an ADR).

## Layout

```
docs/
  README.md                  index: who the docs are for, every page by kind, the Change map, the Docs state block
  tutorials/                 NN-short-title.md (numbered: they are read in order)
  how-to/                    verb-object.md (e.g. add-an-api-endpoint.md)
  reference/                 noun.md (e.g. configuration.md)
  explanation/               topic.md (architecture.md and history.md in every project)
    decisions/
      README.md              ADR index + status of each
      NNNN-short-title.md    one decision each
```

Create a sub-folder only when a kind has more than about 8 pages on one sub-topic. Never add a fifth kind.

## The project's own facts (in `docs/README.md`)

| Section | Holds | Used by |
|---|---|---|
| Opening paragraph | What the project is, and who the docs are for (which languages and tools readers know, which they don't) | Every page: write for that reader |
| `## Change map` | Which source paths are described by which pages | Update mode |
| `## Docs state` | Skill version, commit the docs were checked against | Update mode, readers |

## Modes

Pick the mode from the request and the state of `docs/`.

### A. Create (no `docs/README.md` yet)

1. Read the project's agent guide and work logs if present (`CLAUDE.md`, `AGENTS.md`, `HANDOFF.md`), `README.md`,
   the manifest (`package.json`, `pyproject.toml`, `go.mod`, ...), `git log --format='%h %ad %s' --date=short`, and
   the files each page will describe. Never write a reference table from memory: open the source.
2. Decide the reader: the languages and tools a contributor already knows, and what is new to them.
3. Write the skeleton from [templates.md](templates.md): `docs/README.md` and each folder.
4. Write the pages. Minimum set:
   - one tutorial: the first run, on sample data if the project has any;
   - how-to guides for the common contributor tasks (run, test, the usual kinds of change);
   - reference for every public surface the project has (APIs, CLI, configuration, schema, events, file formats);
   - explanation: `architecture.md`, `history.md`, and the topics readers need to understand the design;
   - one ADR per major decision found in the sources.
5. Write the Change map and the Docs state block. Run the checks.

### B. Update (docs exist)

1. Read the Docs state block: it names the commit the docs were last checked against.
2. `git log --oneline <that commit>..HEAD` and `git diff --stat <that commit>..HEAD` (plus the working tree if
   the user asks for uncommitted work too). This is the change set. Nothing else needs re-reading.
3. Map each changed file to its pages with the Change map. Update those pages only. A changed path the map does
   not cover: find its pages, then add a row.
4. A new decision (a choice between alternatives, a rejected option, an owner's ruling) gets a new ADR. A reversed
   decision gets a new ADR that supersedes the old one; the old one only gets its status changed to
   `Superseded by NNNN`.
5. Add to `explanation/history.md` when the change is a feature or a notable fix.
6. Update the Docs state block. Run the checks.

### C. Record one decision

When the user says "record this decision" or a conversation settles a design choice: write one ADR from the
template, add it to `docs/explanation/decisions/README.md`, and link it from the pages it affects.

## Docs state block

`docs/README.md` ends with this block. Keep its shape: Update mode parses it.

```
## Docs state

| | |
|---|---|
| Written with | docs-keeper <version> |
| Checked against commit | <short hash> (<YYYY-MM-DD>) |
| Uncommitted changes included | yes / no |
```

## Writing rules

- Write for the reader named in `docs/README.md`, not for agents. Agent guides (`CLAUDE.md`, `AGENTS.md`) and work
  logs stay what they are. The docs may repeat them but must never contradict them. If they disagree, the code
  wins: fix the docs, and tell the user which other file is out of date.
- Plain English, short sentences, active voice. Explain a term the first time a page uses it.
- Link files relative to the page, for example `[config.ts](../../src/config.ts)`.
- Facts only from code, git history, the agent guide or work logs. Unverified behaviour says "not yet verified".
- Each ADR names its sources: commit hashes, work-log section, ticket, or the conversation date.
- Never copy secrets, tokens, real ids, personal data or file contents from logs or transcripts.
- Diagrams: plain-text boxes in a code block (renders everywhere).
- Don't document what is not built. Roadmap items go in `explanation/history.md` under "Not built yet".

## Checks before finishing

1. Every page is listed in `docs/README.md`; every ADR in `decisions/README.md`.
2. Every relative link resolves. From the project root: `node skills/docs-keeper/check-links.mjs` (project copy) or
   `node ~/.claude/skills/docs-keeper/check-links.mjs` (global). Exit 0 = all good.
3. Each reference table matches its source file (spot-check names and defaults against the code).
4. Each page passes its kind's "Don't" column in the Diataxis table.
5. The Change map covers every source folder; the Docs state block is updated.

Report to the user: pages added, pages changed, ADRs added, the new Docs state, and anything found in the code that
contradicts the agent guide or work logs.

## Changing this skill

1. Keep it general: anything true for one project only goes in that project's `docs/README.md`.
2. Bump `version` in the frontmatter (semver): **patch** for wording or a fix, **minor** for a new rule, page,
   template or mode, **major** when the docs layout, the Change map or the Docs state block changes shape
   (existing docs need migrating; describe the migration in the changelog).
3. Add an entry at the top of [CHANGELOG.md](CHANGELOG.md): version, date, author, what changed and why.
4. If you also keep a global copy, copy the changed files there. If the `description`
   changed, copy it into the project's loader `.claude/skills/docs-keeper/SKILL.md` too.
5. The next docs run writes the new version into the Docs state block, so readers can see which rules
   produced the current docs.
