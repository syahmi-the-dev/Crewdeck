# 0039. A Crew theme is rebuilt before the 3D reader gets it

- **Status:** Accepted
- **Date:** 2026-12-25
- **Sources:** owner's request, conversation of 2026-12-25; `shared/crewTheme.ts` (`checkGlb`, `cleanModel`), `app/lib/crewPuppet.ts`,
  `app/lib/themeGuard.ts`, `scripts/crewTheme.test.mjs`

## Context

[ADR 0037](0037-crew-themes-are-data-from-github.md) made a theme data, never code, and checked it before it was kept. The check
refused what was known to be bad and let the rest of the file through to three.js. A second look found files that passed and could
freeze the dashboard at every start: an extension used without being declared (three.js reads those too, and it got round the limit on
triangles), an object inside itself, the same block of data read thousands of times, thousands of materials, and values that are not
numbers. None of them ran code. A list of bad things is never complete, and three.js learns new fields with every version.

## Options considered

1. Add these cases to the list of refused things. Short, and open again with the next one.
2. Read the model in a worker or a sandboxed frame. It limits what a freeze reaches, but the picture has to come out of it 30 times a second for
   every robot, and the model would still be unchecked.
3. Build a new file from only the fields Crewdeck knows, each checked, and give three.js that one.

## Decision

Option 3, with a net under it.

- **Only what is named comes through.** `cleanModel` copies known fields into a new description: numbers that are finite, references to
  things that are there, shapes, bones and animations that fit together, objects that form a tree. Anything else is left out;
  anything of the wrong kind refuses the file.
- **What is kept is what was checked.** The rebuilt model and a rebuilt `theme.json` are stored, not the maker's bytes.
- **Checked again in the page,** each time a character is loaded. So themes from an older Crewdeck, and files changed on the disk, get the same check.
- **The net:** a mark is written before a theme is drawn and taken away 3 seconds after its first picture. Two marks left behind in a
  row (the page froze or crashed) and the robots are shown, with a message and Try again in the Crew theme window. A character
  that fails while it is drawn becomes a robot without stopping the others.
- **Names from a theme** are cut and freed of control characters before they are put in a message: the check also prints in a terminal and in GitHub's log.
- **Tests break good files at random** (1,500 in `npm test`): the check always answers, and three.js can read whatever passes.

## Consequences

- A new glTF feature works only after its fields are added to `cleanModel`. Until then it is left out, and the character may look simpler.
- Loading a character costs one check more (about 0.1 s for the largest theme).
- New limits: 200,000 points, 10 million values, 300 materials, 32 textures, 20 skeletons, a description of 6 MB, objects at most 100 deep, triangles only.
- It does not protect against a fault in the browser's own picture, sound or graphics code. The page's own policy and up-to-date browsers do.
- It does not judge taste: a theme may still look bad or flash. Themes in the list are looked at by a person.
