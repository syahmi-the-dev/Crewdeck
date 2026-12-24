# 0024. Every project has a colour, shown only on its name badge: the palette file's, else an automatic one

- **Status:** Accepted
- **Date:** 2026-12-22
- **Sources:** owner's request, conversation of 2026-12-22; `server/utils/palette.ts`, `server/api/projects/color.post.ts`,
  `app/utils/projectColor.ts`, `app/pages/projects/index.vue`

## Context

With many sessions on the board, the owner wants to see at a glance which project each agent works in. Until now the
project name badge was neutral: the rule was "status owns colour" ([ADR 0003](0003-status-model-from-hook-signals.md)),
so cards stay neutral and only status carries colour.

The owner already keeps one fixed colour per project for Mermaid
charts, in a `repos.json` (`repos[].name`, `repos[].mermaid_color`).

## Options considered

1. A fixed set of named colours that avoids the status colours. Safe for the status rule, but it can't match
   those colours (one of them is red, and red is also Failed).
2. Any `#rrggbb` colour, defaulting to a palette file by folder name, shown only on the project name badge.
3. Colour the whole card or its outline by project.

## Decision

Option 2. `projects.color` holds a colour chosen on Projects; without one, a project whose folder name matches a repo
in the palette file takes that colour (`OBSERVER_PROJECT_PALETTE`,
re-read when it changes). Any other project gets an automatic colour when it is first seen (and, at server start,
every project still without one): a random starting hue stepped by the golden angle until it is at least 24° from
every colour other projects show, stored in `projects.color` so it stays put; "Pick another automatic colour" also
avoids the one it replaces. System-temp folders get none. The colour fills only the project name badge in Crew, List and Graph (and a small square on
List's project group headers and the Projects table). Text on the badge is black or white, whichever contrasts more.

## Consequences

- "Status owns colour" now has one exception: the project name badge. Cards, outlines, robots and pills stay status
  only, so a project coloured like a status (one in red, one in lime) still can't be read as a status: the
  status pill with its label and icon is elsewhere on the card.
- Every project has a colour without any setting by hand; projects in the palette file keep their colours there.
- Without `OBSERVER_PROJECT_PALETTE` no palette applies.
