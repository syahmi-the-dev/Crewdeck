# 0025. 3D models are drawn with three.js, glTF only; other 3D files open in their app

- **Status:** Accepted
- **Date:** 2026-12-23
- **Sources:** owner's request, conversation of 2026-12-23 (a game character made by Claude Code with headless Blender);
  `app/components/ModelView.vue`, `shared/types.ts` (`previewKind`), `server/utils/reducer.ts` (`recordPromptFolders`)

## Context

Claude Code can drive Blender from a script and export `.glb`, `.fbx` and `.blend` files. The Gallery showed neither
these files nor, for most scripts, the renders: the shell command does not name what the script writes, and the output
folder is outside a git repository.

## Options considered

1. List 3D files, open them only in their Windows app.
2. Google's `<model-viewer>` element: ready-made, but it needs three.js as well and is the larger package.
3. three.js with its own glTF loader and orbit controls, in one component.

## Decision

Option 3 for `.glb` and `.gltf`, option 1 for `.blend` and `.fbx`. three.js loads only when a model is opened. A model may
load only what is embedded in it or lies in its preview folder, never a web address.

To find a script's files, the reducer also looks in folders the user's own messages name ("put the assets in
`C:\Assets`"), after each shell call and at the end of the turn, for files changed since the last message.

## Consequences

- One more dependency (`three`), in its own chunk.
- Models exported with Draco, meshopt or KTX2 compression are not drawn; the viewer says so.
- Animations are not played.
- A file someone else changes in such a folder during the turn is listed too, like files `git status` reports.
- Folders inside the system temp folder are left out: they hold working files.
