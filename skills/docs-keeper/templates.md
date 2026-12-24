# docs-keeper templates

Copy the block for the kind of page you write. Replace everything in `<angle brackets>`.

## Tutorial (`docs/tutorials/NN-title.md`)

```markdown
# <What the reader will have done, e.g. "Run the app with sample data">

In this tutorial you will <result>. It takes about <N> minutes.

**You need:** <tools and versions>.

## 1. <First step>

<One instruction. The command. What the reader should see.>

## 2. <Next step>

...

## What you did

<Two or three sentences linking each step to the concept behind it, with links to explanation pages.>

**Next:** <link to the next tutorial or a how-to guide>.
```

## How-to guide (`docs/how-to/verb-object.md`)

```markdown
# How to <goal>

Use this when <situation>. Assumes <prerequisites, linked>.

1. <Step.>
2. <Step.>

## Check it worked

<The command or what to look for.>

## Related

- <reference page> · <explanation page>
```

## Reference (`docs/reference/noun.md`)

```markdown
# <Thing> reference

Source: [<file>](<relative path>). <One line on what this covers.>

| <Column> | <Column> | <Column> |
|---|---|---|
| ... | ... | ... |
```

## Explanation (`docs/explanation/topic.md`)

```markdown
# <Topic>

<The question this page answers, in one sentence.>

## <Sub-topic>

<Background, design, trade-offs. Link the ADRs that made each choice.>
```

## Decision record (`docs/explanation/decisions/NNNN-short-title.md`)

```markdown
# NNNN. <Decision as a short statement>

- **Status:** Accepted | Superseded by [NNNN](NNNN-....md) | Rejected
- **Date:** <YYYY-MM-DD>
- **Sources:** <commit hashes, work-log section, ticket, conversation date>

## Context

<The problem and the forces at play. What was known at the time.>

## Options considered

1. **<Option>**: <pros, cons>.
2. **<Option>**: <pros, cons>.

## Decision

<What was chosen, in one or two sentences.>

## Consequences

- <What became easier, what became harder, what must now be kept true.>
```

## Docs index (`docs/README.md`)

```markdown
# <Project>: contributor documentation

<One paragraph: what the project is, who these docs are for.>

| If you want to … | Read |
|---|---|
| learn by doing | [Tutorials](tutorials/) |
| get a task done | [How-to guides](how-to/) |
| look something up | [Reference](reference/) |
| understand why | [Explanation](explanation/) and [Decisions](explanation/decisions/) |

<One section per kind, each listing its pages with a one-line summary.>

## Change map

| Changed | Pages to check |
|---|---|
| <source path or glob> | <pages> |

## Docs state

| | |
|---|---|
| Written with | docs-keeper <version> |
| Checked against commit | <hash> (<date>) |
| Uncommitted changes included | <yes/no> |
```
