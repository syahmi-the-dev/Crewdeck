# 0029. The 3D robots are the flat ones made solid: cartoon look, three gags per status

- **Status:** Accepted
- **Date:** 2026-12-23
- **Sources:** owner's request, conversation of 2026-12-23; `app/lib/robot.ts`, `app/lib/robotMoves.ts`, commit fdc0777
  (the first version)

## Context

The first 3D robots ([0028](0028-3d-crew-robots-from-one-renderer.md)) were glossy toys with thin, jointed arms. The owner
found the flat robots cuter and funnier, and asked for a redesign with three kinds of animation for each status.

## Options considered

1. Keep the glossy figures and only write funnier moves.
2. Rebuild the flat design in 3D: the same proportions, flat colours and ink outlines.

## Decision

Option 2. The robots keep what makes the flat ones cute: a close-up of a big body, stubby arms without hands, small eyes
on a wide visor, a deadpan face, thick outlines. 3D adds what a drawing can't do easily: arms and body that stretch, a head
on a spring that turns all the way round, coming up to the glass.

Each status has exactly three moves, each a small gag (the head slides off the arm it leans on; the hammer hits its
own head). Ended and stopped robots move too, slowly. The shared renderer of 0028 stays.

## Consequences

- No glossy materials, so no environment light to prepare at the start; every shape is drawn twice, for its outline.
- Shapes need soft edges: at a sharp edge the outline has a gap.
- A new status needs three moves; the check in `scripts/robotMoves.test.mjs` insists.
