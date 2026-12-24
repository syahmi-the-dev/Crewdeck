# 0021. Settings → Claude Code is read-only; MCP on/off only inside a running Desk chat

- **Status:** Accepted
- **Date:** 2026-12-18
- **Sources:** owner's decision, conversation of 2026-12-18 (read-only section first,
  then per-chat controls); `server/utils/claudeConfig.ts`, `server/utils/desk.ts` (`probeClaude`, `ask`, `deskMcp`),
  `app/components/ClaudeSetup.vue`, `app/components/DeskMcp.vue`; Claude Code 2.1.352

## Context

The owner asked for Claude Code's settings in the dashboard, like the Claude Code desktop app, plus sections for
plugins, skills and MCP servers. Claude Code offers three ways to reach this. Its control channel (the stream-JSON
`control_request` lines the Desk driver already uses) answers `initialize` (commands, skills, agents, output styles,
models), `mcp_status`, `mcp_toggle`, `mcp_reconnect`, `reload_plugins`, `rewind_files`, `stop_task` and
`apply_flag_settings`. The `claude plugin` and `claude mcp` commands list and change plugins and servers. And the
settings files can be edited directly.

Tested on 2026-12-18: `mcp_toggle` is not per-chat. It writes `disabledMcpServers` for the folder into
`~/.claude.json`, as `/mcp` does, so every later session in that folder is affected.

## Options considered

1. **Full settings editor**: write `~/.claude/settings.json`, enable and disable plugins, add and remove MCP servers.
   It is the most like the desktop app, but each change hits every Claude Code session on the machine, and a bad
   write breaks Claude Code everywhere.
2. **Read-only inventory, plus controls only inside a running Desk chat.** No change to Claude Code's files from the
   Settings page. The one write (MCP on/off) goes through the chat's own Claude Code, which saves it the same way
   `/mcp` would.
3. **Nothing new**: the user runs `/plugin`, `/mcp` and `/hooks` in Claude Code.

## Decision

Option 2. Settings → Claude Code shows per folder what a new session loads. A probe (`probeClaude()`: a short
`claude -p` with hooks off, control requests only, no model call) answers `initialize` and `mcp_status`.
`claude plugin list --json` and the settings files' `hooks` add the rest. It is cached for a minute. A Desk chat's
reply box gets an MCP popover (status, on/off, reconnect) through `ask()` on the chat's process. The popover says that
on/off is saved for the folder.

Not built yet, in the agreed order: `rewind_files` (undo a chat's file edits to a message), `stop_task` (stop one
background task), then plugin and MCP write actions, and editing settings.json last, if at all.

## Consequences

- No new way for the dashboard to break Claude Code's configuration. The only write is the same one `/mcp` makes.
- A Settings visit starts one short `claude` process (about 3 s), which starts the configured MCP servers. claude.ai
  connectors can show "Needs sign-in" in such a probe while a terminal session shows them connected: the list is what
  a headless session sees.
- Hooks that plugins bring are not listed (only the settings files are read).
- Command lines, URLs and hook commands are masked before they leave the server and are never stored.
