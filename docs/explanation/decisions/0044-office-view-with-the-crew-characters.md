# 0044. An Office view: the sessions at desks, drawn by the Crew characters

- **Status:** Accepted; checked in headless Chrome only, not yet watched in a running Crewdeck window
- **Date:** 2026-12-30
- **Sources:** basyrun's request and Hero HQ prototype (`crewdeck-themes/office/`: `Hero-Office.html`, `hero-office.patch` for
  a7fff5c), conversation of 2026-12-30; Agents Office (github.com/iskandarputra/agents_office, MIT) as the idea;
  `app/components/OfficeView.vue`, `app/lib/office.ts`, `app/lib/officeLayout.ts`

## Context

basyrun (a contributor) wanted a 3D virtual office, like Agents Office: each Claude Code session at a desk, its character acting out
what it does. Their prototype was a patch for an older commit with a room (`heroRoom.js`), a tab (`HeroOffice.vue`) and
its own copies of five theme models, 570 KB of base64 in `office-cast.json`, played by their own animation code.

A Crew theme can't be an office: themes are data only, a `theme.json` and `.glb` files
([0037](0037-crew-themes-are-data-from-github.md)), so the office has to be part of Crewdeck.

## Options considered

1. Apply the prototype's patch: built-in models, its own players, captains only.
2. One three.js scene with the room and each character's model loaded into it (a `loadPuppet()` per desk, the built-in
   robots rebuilt for the scene).
3. The room in its own three.js canvas, drawn only when something changes; the characters are the Crew's own
   (`CrewBot.vue` on the shared robot stage, `robot.ts`), laid over the room at their desks.

## Decision

Option 3. The room is the prototype's (desks, skyline, plants, lounge; light and dark palettes added) in
`app/lib/office.ts`. Each desk's captain is a `CrewBot` over the room, cut off at the desk's back edge (a CSS
`clip-path` from the projected edge) so it sits behind the desk; up to three working subagents stand in front of it, and a
"+n" says how many more there are.
The desk's front rail and screen take the session's status colour (`--st-dot`, so the user's own colours too).
Five desks to a floor; a session keeps its desk while it is on the board (also while a filter hides it) and a newcomer
takes the first free one. A floor with no shown session is skipped, so a filter never leaves an empty room in view. A card
per desk under the room carries the status, task and Approve/Deny, and opens the session panel.

The camera is true isometric (since 2026-12-31, the maintainer's request; before, the back wall ran at 7° on screen and
the left one at 71°): it stands equally far along x, y and z, so both walls and all floor edges run at 30°. The room is
fitted to the canvas from its corners. Characters are stacked by how near their place is to the camera (`zIndex`).

## Consequences

- Every Crew theme, the Random choice, the robots, a broken theme falling back to the robots
  ([0039](0039-a-crew-theme-is-rebuilt-before-it-is-read.md)) and reduced motion work in the office as in Crew, with
  no second copy of any of it. Built-in model copies would have gone stale when a theme changed and bypassed the theme check.
- The room costs nothing between changes: no animation loop of its own. The characters are cells of the one shared
  WebGL renderer, plus the room's: two WebGL contexts for the page.
- The characters are pictures over the room, not in it: they don't turn with the camera, and nothing but the desk
  edge hides them. The camera is fixed (no walking, no turning), which keeps that from showing.
- No terminal, walk mode or delivery robot, unlike Agents Office; none of its code or assets is used.
