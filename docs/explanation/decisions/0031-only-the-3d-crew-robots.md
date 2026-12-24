# 0031. Only the 3D Crew robots; the flat ones are removed

- **Status:** Accepted
- **Date:** 2026-12-24
- **Sources:** owner's request, conversation of 2026-12-24; `app/components/CrewBot.vue`

## Context

[0028](0028-3d-crew-robots-from-one-renderer.md) kept the flat Lottie robots as a setting and for browsers without WebGL.
Since then only the 3D robots were developed ([0029](0029-3d-robots-keep-the-flat-ones-character.md),
[0030](0030-round-subagent-robots-in-the-status-colours.md)); the flat ones lagged behind and every new status needed work twice.

## Options considered

1. Keep both, with the setting.
2. Remove the setting but keep the flat robots for browsers without WebGL.
3. Remove the flat robots completely; without WebGL show a still robot icon.

## Decision

Option 3. The setting, the Lottie files, their generator and the `lottie-web` package are gone.

## Consequences

- A new status needs moves in `robotMoves.ts` only.
- Without WebGL the robots don't move; the status label, icon and colour still tell the status.
- Replaces the "flat robots stay" part of 0028.
