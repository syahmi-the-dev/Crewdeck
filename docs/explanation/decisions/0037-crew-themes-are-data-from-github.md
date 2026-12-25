# 0037. Crew themes are data from other people's repositories

- **Status:** Accepted
- **Date:** 2026-12-25
- **Sources:** owner's request, conversations of 2026-12-24 and 2026-12-25; `shared/crewTheme.ts`, `server/utils/crewThemes.ts`,
  `app/lib/crewPuppet.ts`, `crew-themes.json`

## Context

The owner wants people to contribute their own characters in place of the robots: another robot, a person, an animal, with
their own animations. Each theme lives in its maker's public repository, Crewdeck has a list of them, and the user installs
one from a menu. Main agents and subagents may use different themes. A maker may change or break their repository at any time.

The built-in robots are code (`robot.ts`, `robotMoves.ts`). Code from others would run on the dashboard's page, which can
approve what Claude does and read local files.

## Options considered

1. A theme is code, like the robots. The most freedom, and every theme could take over the computer.
2. A theme is flat animation (Lottie, sprite sheets). Safe, but it can't take the status colours or the cartoon look.
3. A theme is a 3D file (`.glb`: model, skeleton, animations) and a `theme.json` that says which animation plays for which status.

## Decision

Option 3: **data only, never code**.

- **Checked before anything is kept** (`checkCrewTheme`): the format, the names of files and animations, the size of the files,
  triangles, bones and pictures, no address of another file inside, and no part that claims to be bigger than the file.
- **A version is one exact commit.** The list names the commit that was looked at; a repository that is not in the list is
  read at its newest commit at the moment of the click. A new version is checked first and then kept beside the old one
  (changed 2026-12-25 at the owner's request; before, it replaced it), so a broken repository can't break an installed theme and you can go
  back. A badge with the first 7 characters of the commit tells them apart. Nothing switches to the new one by itself. A folder read again
  replaces itself: its badge comes from the contents of its files.
- **No theme is fetched before a click** on Install or Update. Opening the window asks GitHub only for the number of stars, in one request for
  all themes, to put the most starred ones first (added 2026-12-25 at the owner's request). The list ships with Crewdeck, and so does the picture of each theme in it (`public/crew-themes/`): looking at the list loads no picture from the network.
- **An agreed repository name**, `crewdeck-theme-<name>`: people can find themes by it, and the list can show a name and an author from the
  address alone. The list takes only that name; installing from an address takes any, because the check is what protects.
- **Sounds are data too** (added 2026-12-25): up to three short files, checked by their first bytes, played only for someone who turned sounds on.
- **Two choices**, main agents and subagents, each a theme, the robots, or Random (each agent keeps the one drawn from its id; nothing is stored). A theme can bring a second character for subagents.

## Consequences

- A maker needs a 3D program or three.js, not Crewdeck's code. `scripts/crew-theme.mjs` gives them the same check.
- A status without its own animation borrows one (`CREW_FALLBACK`); a model without animations is moved as a whole.
- The robots stay as code and are the fallback: a theme that is missing or damaged shows them.
- Updates of a listed theme arrive with a new Crewdeck version, because the list names the commit.
- Every kept version takes its own space (up to about 20 MB) until it is removed, and Random draws from all of them.
- What a character looks like is not judged by a program. Someone looks at a theme before it enters the list.
