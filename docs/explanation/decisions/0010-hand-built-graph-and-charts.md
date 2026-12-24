# 0010. Hand-built graph and charts instead of libraries

- **Status:** Accepted; the graph view was removed on 2026-12-25 (Crew shows the same subagents), the charts stay
- **Date:** 2026-12-08 (charts); 2026-12-09 (graph)
- **Sources:** 59277a8, 2e93121

## Context

The first graph view used Vue Flow (`AgentGraph.vue`). The graph has a simple shape: one session with a tree of
subagents, never cross-project edges (a session's subagents always share its folder). Analytics needs only bar charts.

## Options considered

1. **Libraries** (Vue Flow for the graph, a chart library for bars): pan, zoom and layout for free, plus bundle size,
   styling work to match the boxy look, and another dependency to update.
2. **Plain CSS tree and hand-built SVG bars.**

## Decision

Option 2. `SessionTree.vue` (plain CSS) replaced Vue Flow in the 2e93121 redesign, and the `@vue-flow/*` packages were
removed. `BarChart.vue` draws SVG bars.

## Consequences

- Fewer dependencies; the look follows the shared CSS tokens (`--viz-series-1` for a single series).
- Long subagent lists fold: running ones first, then the 3 newest finished (dimmed), the rest behind a toggle.
- No pan or zoom. Add a library only if a view really needs it.
