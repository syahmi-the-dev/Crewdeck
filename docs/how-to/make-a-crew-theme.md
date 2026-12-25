# Make a Crew theme

**Goal:** put your own 3D character in place of the robots, and share it. Do you let an AI agent make it? Read this page too, then use
[the brief at the end](#7-let-your-own-agent-make-it).

A Crew theme is a public GitHub repository with a `theme.json` and one or two `.glb` files. It has no code: Crewdeck reads
those files and nothing else. Why: [ADR 0037](../explanation/decisions/0037-crew-themes-are-data-from-github.md).

## 1. Name the repository

**`crewdeck-theme-<name>`**: small letters and digits, words joined with one `-`.

| Repository | Shown as |
|---|---|
| `someone/crewdeck-theme-cat` | Cat, by someone |
| `someone/crewdeck-theme-space-cats` | Space Cats, by someone |

The theme list takes only this pattern. Also give the repository the GitHub topic `crewdeck-theme`, so people can find it.
Put these at its top level:

```
crewdeck-theme-cat/
  theme.json      needed
  captain.glb     needed: the character of main agents
  helper.glb      optional: another character for subagents (without it, a small captain)
  README.md       a picture and a few words
  LICENSE
  preview.png     optional, for your README
  source/         optional: your Blender file or code; Crewdeck never reads it
```

## 2. Make the character

Any program that exports binary glTF (`.glb`) works: Blender, or code with three.js and its `GLTFExporter`.

- It looks towards +Z, with Y up. The size does not matter: Crewdeck fits it to the circle.
- Everything in one file, without Draco or meshopt compression. Pictures are PNG or JPEG.
- Crewdeck keeps only what it knows of a model: objects, triangles, skeletons, animations of position, turn, size and shape keys, materials, PNG and JPEG pictures. Lights, cameras, custom properties, lines and points are left out or refused ([ADR 0039](../explanation/decisions/0039-a-crew-theme-is-rebuilt-before-it-is-read.md)).
- Limits per file: 10 MB, 60 000 triangles, 200 000 points, 300 materials, 500 objects (and 500 separate parts to draw), 200 bones, 100 animations, 8 pictures of at most 2048 × 2048. Many
  characters are on screen at once, so less is better.
- Give every animation a name. It repeats, so let it end where it began.
- Materials with these names get special care:

| Material name | What Crewdeck does |
|---|---|
| `StatusColor` | Gets the colour of the session's status |
| `TypeColor` | Gets the colour of the kind of subagent |
| starts with `NoOutline` | No ink outline (eyes, whiskers, thin lines) |

## 3. Write theme.json

```json
{
  "format": 1,
  "name": "Cat",
  "author": "someone",
  "licence": "MIT",
  "description": "An orange tabby, with grey kittens as subagents.",
  "captain": "captain.glb",
  "helper": "helper.glb",
  "animations": {
    "idle": ["Sit", "Wash"],
    "running_tool": ["Laptop"],
    "needs_approval": ["Wave"],
    "failed": ["Faint"]
  },
  "helperAnimations": { "idle": ["Sit"], "typing": ["Laptop"] },
  "once": ["Faint"]
}
```

- Needed: `format`, `name`, `author`, `licence`, `captain`.
- `animations`: for each status, the names of one or more animations; Crewdeck changes between them. Only `idle` is really
  wanted: a status you leave out borrows one.
- Main agents: `thinking`, `running_tool`, `waiting_subagent`, `needs_approval`, `your_turn`, `failed`, `unresponsive`, `idle`,
  `ended`. Subagents: `thinking`, `planning`, `typing`, `hammering`, `searching`, `needs_approval`, `completed`, `failed`, `stopped`.
- `once`: animations that play one time and stay in their last pose.
- `style`: `"cartoon"` (the default: three flat tones and an ink outline, like the robots) or `"as made"` (your own materials).
- `view`, and `helperView` for the helper: `{ "zoom": 1, "x": 0, "y": 0, "turn": 0 }` moves the character in its circle; `turn` is in degrees.

**Sounds (optional).** Beside the characters, for people who turn sounds on in the theme window:

```json
"sounds": { "needs_approval": "ask.mp3", "your_turn": "done.mp3", "failed": "oh-no.mp3" }
```

`.mp3`, `.ogg` or `.wav`, at most 300 KB each, and cut off after 5 seconds. Crewdeck plays its own notes for one you leave out. Only main
agents make a sound. Use sounds you made or may share.

## 4. Make it move well

People see a character for hours, small, from the corner of their eye. The robots that come with Crewdeck are the bar to reach.

- **Design for a small circle.** Main agents are about 106 pixels wide on the board, subagents about 60, on a bright colour that changes
  with the status. Large head and hands, one clear prop at a time, nothing thin. What leaves the circle is cut off.
- **The outline tells the status.** Squint: arms up, slumped, bent over a laptop. If two statuses look the same as a black shape,
  change one.
- **Each animation is a small story** of 3 to 7 seconds with one surprise in it: he waits, looks at his watch, the watch falls off.
- **Timing makes it alive.** A slow start, a fast snap (2 to 4 pictures of 30 a second), a little too far, back, and then *hold* it. The
  same speed all the way looks like a machine.
- **Nothing stops at once.** Ears, hair, tail, tie follow later and swing out. Breathing and blinking never stop.
- **The face changes at the same moment as the body**: eyes wide, shut, narrow.
- **Several per status**, so it does not repeat all day: about 5 each, and more for what is seen most (`running_tool`, `typing`, `idle`).
- **A loop ends where it began**, with the same pose and speed. One that ends in another pose, such as a fall, goes in `once`.

Examples with all their code in `source/` (three.js, no 3D program): [Happy Cat](https://github.com/syahmi-the-dev/crewdeck-theme-happy-cat),
[Mad Goose](https://github.com/syahmi-the-dev/crewdeck-theme-mad-goose), [Smooth Agent](https://github.com/syahmi-the-dev/crewdeck-theme-smooth-agent).
Learn from how they are built; make a character of your own.

## 5. Check it and look at it

1. `node scripts/crew-theme.mjs <your folder>` says what is wrong, in the same words as the menu.
2. `node scripts/crew-theme-pictures.mjs <your folder>` draws every animation as a row of still pictures, in the colour of its status and
   once at its real size, and prints where the pictures are. It also says how many animations each status has and which ones jump when
   they repeat. `--only=Wave,Sit` draws only those. It uses Edge (on a Mac also Chrome) without showing it.
3. The robot button in the top bar → **From a folder…** installs it from your disk. Look at every status with **Show as**.
4. After a change, click the update button on its card: the folder is read again. A version with a problem is not installed; the old one stays. The badge beside the name changes with the files, so you can see that the new ones are in.

## 6. Share it

Push it to GitHub. Anyone can now install it with its address. To put it in the theme list, open a pull request that adds an
entry to [crew-themes.json](../../crew-themes.json):

```json
{ "repo": "someone/crewdeck-theme-cat", "commit": "<all 40 characters>", "licence": "MIT", "description": "An orange tabby." }
```

The same pull request adds the picture people see before they install it: `public/crew-themes/<owner>--crewdeck-theme-<name>.webp`, all small
letters, 600 × 400, at most 60 KB, for example your theme in six statuses. Crewdeck ships it, so looking at the list loads nothing from GitHub.

`name` and `author` follow from the address; add them only to show something else. `npm test` refuses a wrong name, a short commit or a missing picture;
`node scripts/crew-theme.mjs --list` downloads every theme of the list at its commit (which must be in the main branch of the maker's repository) and checks it. GitHub runs both on your pull request.
The list shows the most starred themes on GitHub first.

For a new version, open a pull request with the new commit. Whoever reviews it installs that commit and looks at every status. People who have the old version keep it; the new one is installed beside it, and the badge shows its commit.

## 7. Let your own agent make it

An agent can do all of this, because a character can be made in code. It needs a copy of Crewdeck beside your theme (`git clone`, then
`npm ci` in it) for this page and the two scripts. Fill in the first lines and give it this:

```text
Make a Crew theme for Crewdeck: 3D characters that act out what AI coding agents are doing.

Main character: <who, looks, mood, what is typical of them>
Subagents: <a smaller companion, or "the same character">
My theme folder: <path>/crewdeck-theme-<name>
Crewdeck's folder: <path>/crewdeck  (read only: change nothing in it)

First read docs/how-to/make-a-crew-theme.md in Crewdeck's folder. It has the format, the limits and what good movement is.
Then look at the source/ folder of one of the example themes named there to see how a character is built in code.

Work in this order, and look at the pictures yourself after every step:
1. The character standing still. Show it to me before you animate it.
2. One animation for each status, so that every status can be told apart at the small size.
3. More animations: about 5 per status, more for running_tool, typing and idle.

Check from Crewdeck's folder:
  node scripts/crew-theme.mjs <my theme folder>             must say it is a good Crew theme
  node scripts/crew-theme-pictures.mjs <my theme folder>    open every picture it names; no line may start with JUMP

For each animation, look at its row and say in one sentence what happens in it. If you cannot tell from the pictures, nobody can:
make the movement bigger or simpler. Look at the small circle on the left too.

Rules: a character of our own, no known characters, brands or real people. Only sounds, pictures and models we may share.
Put the code that makes the files in source/, and a README.md, a LICENSE and a preview.png in the folder.
Do not commit, push or publish anything before I say so.
```

Still pictures do not show everything. Before you share it, watch the theme in Crewdeck yourself (**From a folder…**, then **Show as**).
