# 0026. The chat is laid out like Claude Desktop; the rest of the dashboard stays boxy

- **Status:** Accepted
- **Date:** 2026-12-23
- **Sources:** owner's request with seven Claude Desktop screenshots, conversation of 2026-12-23;
  `app/components/SessionInspector.vue` (the message box), `ModelMenu.vue`, `ContextGauge.vue`, `ChatLine.vue`, `ToolGroup.vue`

## Context

The message box in the session panel had grown to a row of nine controls: files, commands, three dropdowns, two
popovers, Send, and the context gauge above it. The conversation looked like the Claude Code terminal with optional
bubbles. The owner uses Claude Desktop beside Crewdeck and asked for the same look.

## Options considered

1. Keep the row of controls and only change colours and corners.
2. Follow Claude Desktop's layout: one rounded box with a + menu and one round button, and a quiet row below it.
3. The same for the whole dashboard.

## Decision

Option 2, for the session panel only. The + menu holds what is used now and then (files, folder path, commands, MCP servers,
permission mode, Remote Control). The row below shows what the next message runs with: folder and permission mode on the
left, model with effort and the context gauge on the right. In the conversation your messages are bubbles on the right,
Claude's text is plain, and tool calls read as words ("Ran 2 commands, read a file").

The terminal look stays available: Settings → General → Chat look.

## Consequences

- The chat has rounder corners (8 to 16 px) than the rest of the dashboard (4 px).
- Left out, because headless Claude Code or Crewdeck has nothing behind them: Continue in cloud, voice input,
  running a code block, and Bypass permissions (the server refuses that mode). The Ultracode switch was left out too
  until 2026-12-25: headless Claude Code takes it as a setting (implementation notes §4c).
- "Add a folder path" only writes the path in the message: a running headless chat takes no extra folder.
- Sessions that are not a running New Chat get the same box without the model, mode, MCP and Remote Control controls.
