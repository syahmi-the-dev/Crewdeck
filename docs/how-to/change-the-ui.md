# How to change the UI

Use this for any change under `app/`. The rules below come from the owner's corrections while testing; breaking
them has caused real bugs.

## Rules

- **Nothing moves under the pointer or the selection.** Live updates must not change scroll or selection. Board
  cards and groups use [stableOrder.ts](../../app/utils/stableOrder.ts). Hover must not change layout.
- **Status owns colour.** One exception: the project name badge takes the project's colour ([ADR 0024](../explanation/decisions/0024-project-colour-on-the-name-badge.md); use `projectBadge()` from [projectColor.ts](../../app/utils/projectColor.ts)). Agent type uses a label and an icon, not a colour; only a subagent robot's head (`headColor()` in [CrewView.vue](../../app/components/CrewView.vue)) and the shape on its chest differ by type. Every status has a label and an icon
  ([status.ts](../../app/utils/status.ts)). Single-series charts use `--viz-series-1`.
- **Boxy and minimal.** `--ui-radius` is 0.1667rem, so `rounded-md` is 4 px; inputs use `rounded-lg` at most.
  Panels use `.obs-card`. Shared classes are in [main.css](../../app/assets/css/main.css): `.obs-page-title`,
  `.obs-panel-head`, `.obs-seg`, `.obs-table`, `.obs-dot`.
- **One column, stacked.** Don't put panes side by side if it squeezes content.
- **Show everything, with state as styling.** For example, all subagents are listed: working ones with a blinking
  dot in the colour of Thinking or Running, finished ones dimmed with a grey dot.
- **Chat reads like a chat.** Oldest first, opens scrolled to the newest message, reply box at the bottom.
- **Every text goes through `tr()`** (or `trn()` for one and many), written out in the call, then `node scripts/i18n.mjs --write`
  and a translation in every language file ([translate-crewdeck.md](translate-crewdeck.md)).
- **Secondary controls go in a Filter popover or behind "show more"**, not in the toolbar. Filters live in the URL
  query.
- **No fake telemetry.** No invented progress percentages; token counts show "as of".
- **Highlights are neutral.** The keyboard triage highlight is a dashed outline in the text colour, apart from the lime
  "last opened" outline, because status owns colour.
- **Keep the layers in order.** Session slide-over `z-40` < code panel `z-[45]` < dialogs, popovers and menus `z-50`
  < toasts `z-100`. The `z-50` values are set in [app.config.ts](../../app/app.config.ts), because Nuxt UI gives these
  no z-index of its own. A menu or dialog without them opens behind the panels.

## Steps for common changes

### Use a new icon

1. Use the `i-lucide-*` name in the component.
2. If the name is written as a literal in a template, you are done: `icon.clientBundle.scan` in
   [nuxt.config.ts](../../nuxt.config.ts) finds it at build time.
3. If the name is picked at runtime (built in a computed value or a lookup table, as for statuses and agent types),
   also add it as `lucide:<name>` to `icon.clientBundle.icons`. Without this it is missing, because
   `fallbackToApi: false` keeps the app offline.

### Add a heavy library

Load it only when it is needed, as the existing ones are:

| Library | Loaded by | When |
|---|---|---|
| CodeMirror 6 | `await import('~/lib/codemirror')` in [CodePanel.vue](../../app/components/CodePanel.vue) | The code panel opens |
| mermaid | `import('mermaid')` in [Markdown.vue](../../app/components/Markdown.vue) | A ```` ```mermaid ```` block appears |
| three.js | `import('~/lib/robot')` in [CrewBot.vue](../../app/components/CrewBot.vue); [ModelView.vue](../../app/components/ModelView.vue) | A Crew robot is drawn; a model is opened in the Gallery |

1. Install it (see [Add a package](#add-a-package)).
2. Put the setup code in its own module (as [app/lib/codemirror.ts](../../app/lib/codemirror.ts) does) and import it
   with a dynamic `import()` from the component. Import only its types statically (`import type`).
3. If it is CommonJS, add it to `vite.optimizeDeps.include` in `nuxt.config.ts`, so the dev server doesn't reload on
   first use.

### Share state between components

Use a composable in [app/composables/](../../app/composables/) that wraps `useState('<key>', …)`. Use the existing ones
instead of passing props across the page:

| To … | Call |
|---|---|
| Open a file in the code panel, optionally at lines | `useCodePanel().open('src/a.ts:10-20', sessionFolder)`; a folder only: `openFolder(path)` |
| Take files dragged onto an element | `const drop = useFileDrop(add, enabled)`: `v-on="drop.on"` on it, `drop.over` for the "Drop files" overlay |
| Open New Chat with a folder filled in | `useNewChat().value = path` |
| Let the user choose a folder, and ask before Claude may work in a new one | `const { pick, allow } = useFolderAccess()` |
| Show model names with their version ("Opus 5.5") | `useDeskModels()` (asks `/api/desk/models` once per page load) |
| Add the `/` commands-and-skills list to a text box | `useCommandPicker(text, load, box)` with [CommandMenu.vue](../../app/components/CommandMenu.vue), as in [NewChatButton.vue](../../app/components/NewChatButton.vue) |

### Add a setting that lives in this browser only

For display choices that the server doesn't need (like Chat look or Claude's thinking):

1. Add a composable next to `useChatBubbles()` and `useThinkingMode()` in
   [useChatBubbles.ts](../../app/composables/useChatBubbles.ts): `useState` with the value from `localStorage`
   (key `observer:<name>`, read only on the client), and a `watch` that writes it back.
2. Add its control to [SettingsPanel.vue](../../app/components/SettingsPanel.vue).

A setting the server must know goes in the `settings` table instead (see [settings.md](../reference/settings.md)).

### Change the Crew robots

1. A move: edit [robotMoves.ts](../../app/lib/robotMoves.ts). It returns only what differs from the resting pose, as a
   function of time. Every status has five or more; to change one, write a new function and put it in its status's list.
2. The look, the tools in the hands or the light: edit [robot.ts](../../app/lib/robot.ts).
3. Run `node scripts/robotMoves.test.mjs`: it fails when a status has fewer than five moves or a move jumps. Then look at it in the app:
   the circle cuts off what goes too far up or to the side.

Another character instead of the robots is a Crew theme, not a change here: [make-a-crew-theme.md](make-a-crew-theme.md).

### Change a status colour

Every default colour of a status is in one table in [main.css](../../app/assets/css/main.css): `.st-<status>`, light and dark.

1. Change its values there. `--st-fill` (behind the robot) and `--st-ring` (border of circle and card) are two shades of
   one hue; `pill`/`on` are the filled label and its text, `dot` the dots, `ink` text on a plain surface.
2. Use it in a component with the status and what it paints: `class="st-running_tool st-ink"`, or the classes of
   `sessionMeta()` / `agentMeta()` in [status.ts](../../app/utils/status.ts). Never write a status's colour out in a component:
   the user can change it (Settings → Colours).
3. A new look needs a row in main.css, its key in `COLOR_STATUSES` in [colors.ts](../../app/utils/colors.ts) and its label in
   `COLOR_LOOKS` in status.ts; Settings → Colours then lists it.
4. Keep the three greens far apart: Thinking is yellow-green (lime), Running blue-green (teal), Completed dark green.
5. Check light and dark mode: the robot must stay readable on the fill.

For the accent use `--obs-accent` (outlines, selected things), `--obs-accent-ink` (text), `--obs-accent-mid` (small marks) or
`--obs-accent-soft` (pale background), not a lime class. A `primary` solid `UButton` takes `--obs-btn`.

### Add a keyboard key on Live

The keys live in [useTriage.ts](../../app/composables/useTriage.ts), used by [index.vue](../../app/pages/index.vue).

1. Add a `case` to the `switch` in `onKey`. Use `target()` for the highlighted session and call the same endpoint or
   composable a button uses. Call `e.preventDefault()` only when the key did something (the `default: return` skips
   it).
2. Add the key and its label to `KEYS` in [TriageHelp.vue](../../app/components/TriageHelp.vue).
3. Don't change the guards at the top of `onKey`: keys are ignored while typing (inputs, the reply box, the code
   panel), with a dialog, menu or list open, with the slide-over open over the board, and with Ctrl, Alt or Meta
   held.

### Add a package

Install with `npm install <pkg>`. `.npmrc` skips install scripts, because better-sqlite3 would try to compile and fail.

## Check it worked

Run the [quick checks](test-a-change.md). Look at the changed screen in light and dark mode, at full width and under
1024 px. If you added a panel, menu or dialog, open it with the session slide-over and the code panel open: it must
show on top.
