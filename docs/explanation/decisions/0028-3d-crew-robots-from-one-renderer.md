# 0028. The Crew robots are 3D, drawn from code by one shared renderer; the flat ones stay as a setting

- **Status:** Accepted; the flat robots it kept are removed by [0031](0031-only-the-3d-crew-robots.md)
- **Date:** 2026-12-23
- **Sources:** owner's request, conversation of 2026-12-23; `app/lib/robot.ts`, `app/lib/robotMoves.ts`,
  `app/components/CrewBot.vue`, `scripts/robotMoves.test.mjs`

## Context

The Crew view shows a robot per agent, animated by its status, as flat Lottie drawings with one loop per status. The
owner asked for a better looking robot with three.js (in the app since [0025](0025-three-js-viewer-for-gltf.md)) and
several animations, and to keep the old robots as an option.

## Options considered

1. A model made in Blender (`.glb`) with baked animations: more detail, but a binary file to rebuild for every change,
   and it needs a clip per move and status.
2. A robot built from simple shapes in code, posed by functions of time.
3. One WebGL canvas per robot, or one renderer for all.

## Decision

Option 2, with one renderer for all robots. Browsers allow only about 16 WebGL contexts per page, and a board easily has
more robots than that. The renderer draws every visible robot into its own cell of one drawing, then copies each cell to
the robot's own 2D canvas.

A move returns only what differs from the resting pose, so any two moves can be blended when the status changes. Each
status has 2 to 4 moves; a robot changes between them every 6 to 11 seconds. The moves stay decoration: which status is
shown still comes only from real events.

The flat robots stay: Settings → General → Crew robots, and automatically where WebGL is missing.

## Consequences

- three.js also loads on the Live page while the 3D robots are on.
- Measured with 12 robots on the owner's laptop: 12 % of the page's main thread, against 32 % for the flat ones.
  The graphics chip works more; how much was not measured.
- A new status needs moves in `robotMoves.ts` and a segment in `scripts/crewLottie.mjs`.
