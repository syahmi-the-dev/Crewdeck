# 0030. Subagent robots are round, and show Thinking or Running in the main agent's colours

- **Status:** Accepted
- **Date:** 2026-12-23
- **Sources:** owner's request, conversation of 2026-12-23; `app/lib/robot.ts`, `app/lib/robotMoves.ts`,
  `app/components/CrewView.vue`, `app/utils/status.ts`

## Context

The owner liked the redrawn 3D robots ([0029](0029-3d-robots-keep-the-flat-ones-character.md)) but found the subagents,
copied from the flat robot with a square head and one eye, not cute enough. Each status should also have more variety, and
a subagent's circle should follow the main agent's colours. A working subagent was always shown as "Working" on a dark
green circle, although the dashboard knows whether it has a tool call open.

## Options considered

1. Store Thinking and Running as new subagent statuses in the database and the reducer.
2. Keep the stored status `working` and decide in the browser from `currentTool`: a call open is Running, none is Thinking.

## Decision

Option 2: nothing new is stored and no hook is added. `agentMeta()` in `app/utils/status.ts` gives the label and colour
everywhere subagents are listed; `agentCircle()` in `CrewView.vue` fills the circle. Completed and Stopped stay quiet, so
finished subagents don't compete with working ones. For main agents and subagents alike, the circle's border and its
background are two shades of the status hue, so the edge stays visible.

The 3D subagent has a round head in the colour of its type, a white face with two shiny eyes, a mouth, two feelers, and a shape on its chest by type
(Explore a circle, Plan a triangle, others a square).
The flat subagent robot is unchanged. Every status now has at least five moves, and a robot shows all of them in random
order before one comes back; the running ones have more (power-up with golden hair, mad typing, saw). A thinking subagent has its own moves, apart from those of its tools.

## Consequences

- General-purpose subagents are yellow (pink at first, which the owner did not want): their old lime would vanish on the lime Thinking circle.
- Between two tool calls a subagent turns to Thinking for a moment, as the main agent does.
- The flat robots have no thinking loop for subagents and play the planning one.
- Replaces "exactly three moves" in 0029; `scripts/robotMoves.test.mjs` now insists on five or more.
