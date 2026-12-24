# 0036. The user's colours are a small style sheet over the defaults

- **Status:** Accepted
- **Date:** 2026-12-25
- **Sources:** owner's request, conversations of 2026-12-24 and 2026-12-25; `app/utils/colors.ts`, `app/assets/css/main.css`

## Context

The owner wants to change the background, the accent, the main buttons and the colours of each robot status (for example pink
for a session that hit the plan limit). Colours made by others are not wanted: only the user's own choice. Until now a
status's colours were written out as classes in four tables and several components.

## Options considered

1. Ready-made colour themes to pick from.
2. A colour per element, saved on the server with the other settings.
3. A few choices (background, accent, buttons, fill and border per status), saved in the browser; everything else follows.

## Decision

Option 3. All status colours moved into one table in `main.css`. A choice becomes a `<style>` element laid over it, so with
nothing chosen the default look is untouched. CSS works out the rest from the choice (`oklch(from …)`): black or white text on
a colour, a border that fits the fill, the shades around the background. Each theme has its own background, kept dark or
light enough to read on.

## Consequences

- Saved per browser, like the theme and the pinned sessions: another browser has its own colours.
- Only `#rrggbb` values and known names reach the style sheet (`cleanColors`), because it is CSS text.
- Every status keeps its label and icon, so two statuses with the same colour can still be told apart.
- A component must not write out a status or accent colour, or it won't follow the choice.
- Needs a browser with relative colours: Edge or Chrome 119, Safari 16.4 or newer.
