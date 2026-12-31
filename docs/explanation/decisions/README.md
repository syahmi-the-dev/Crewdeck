# Decision records

Each file records one decision: the context, the options, what was chosen and what follows from it. An accepted
record is not rewritten. If a decision is reversed, a new record supersedes it and the old one's status changes.
Template: [skills/docs-keeper/templates.md](../../../skills/docs-keeper/templates.md).

| # | Decision | Status | Date |
|---|---|---|---|
| [0001](0001-hooks-not-mcp-reporting.md) | Report activity through hooks, not an MCP tool | Accepted | 2026-12-08 |
| [0002](0002-one-nuxt-app-in-docker-with-sqlite.md) | One Nuxt 4 app in Docker, one SQLite file | Superseded by [0013](0013-run-on-the-windows-host.md) | 2026-12-08 |
| [0003](0003-status-model-from-hook-signals.md) | Status model only from real hook signals | Accepted | 2026-12-08 |
| [0004](0004-runtime-adapter-boundary.md) | Runtime-specific code behind an adapter boundary | Superseded by [0014](0014-claude-code-only.md) | 2026-12-08 |
| [0005](0005-browser-approval-once-with-origin-guard.md) | Browser approval: opt-in, once only, origin-guarded | Accepted | 2026-12-08 |
| [0006](0006-reply-through-stop-hook-rewake.md) | Reply from the browser through a Stop hook with asyncRewake | Accepted (experiment) | 2026-12-09 |
| [0007](0007-stop-at-next-tool-call.md) | Stop at the next tool call, as an install option | Accepted | 2026-12-10 |
| [0008](0008-hide-temp-folder-probe-sessions.md) | Hide temp-folder probe sessions from the live board | Accepted | 2026-12-09 |
| [0009](0009-usage-limits-from-status-line.md) | Usage limits from the status line and a headless usage request | Accepted | 2026-12-14 |
| [0010](0010-hand-built-graph-and-charts.md) | Hand-built graph and charts instead of libraries | Accepted; graph view removed 2026-12-25 | 2026-12-09 |
| [0011](0011-diataxis-docs-kept-by-a-skill.md) | Diataxis docs kept by the docs-keeper skill | Accepted | 2026-12-14 |
| [0012](0012-docs-keeper-is-a-general-skill.md) | docs-keeper is one general skill; project facts live in docs/README.md | Accepted | 2026-12-14 |
| [0013](0013-run-on-the-windows-host.md) | Run on the Windows host, not in Docker | Accepted | 2026-12-17 |
| [0014](0014-claude-code-only.md) | Watch Claude Code only; remove the Antigravity agents adapter | Accepted | 2026-12-17 |
| [0015](0015-new-chat-drives-headless-claude-code.md) | New Chat drives headless Claude Code over stream-JSON; the board still comes from hooks | Accepted | 2026-12-17 |
| [0016](0016-code-panel-shows-local-files-raw.md) | The code panel opens any local file raw, with guards | Accepted | 2026-12-17 |
| [0017](0017-remove-project-hides-it.md) | "Remove from the list" hides a project; its sessions and history stay | Accepted | 2026-12-18 |
| [0018](0018-desk-chats-follow-claude-code-defaults.md) | Desk chats follow Claude Code's own defaults and labels | Accepted | 2026-12-17 |
| [0019](0019-windows-toasts-from-the-server.md) | Windows notifications come from the server, not only from the browser | Accepted | 2026-12-18 |
| [0020](0020-open-in-ide-antigravity-only.md) | "Open in IDE" supports only the Antigravity IDE, through a list other IDEs can join | Accepted | 2026-12-18 |
| [0021](0021-claude-code-inventory-read-only.md) | Settings → Claude Code is read-only; MCP on/off only inside a running Desk chat | Accepted | 2026-12-18 |
| [0022](0022-desk-start-finds-claude-and-retries.md) | A Desk chat finds `claude.exe` itself and retries a start while Claude Code is missing | Accepted | 2026-12-19 |
| [0023](0023-chat-host-outlives-server-restarts.md) | New Chats run on a separate chat host, so the server can restart without ending them | Accepted | 2026-12-19 |
| [0024](0024-project-colour-on-the-name-badge.md) | Every project has a colour, shown only on its name badge: the palette file's, else an automatic one | Accepted | 2026-12-22 |
| [0025](0025-three-js-viewer-for-gltf.md) | 3D models are drawn with three.js, glTF only; other 3D files open in their app | Accepted | 2026-12-23 |
| [0026](0026-chat-laid-out-like-claude-desktop.md) | The chat is laid out like Claude Desktop; the rest of the dashboard stays boxy | Accepted | 2026-12-23 |
| [0027](0027-next-step-card-through-a-small-mcp-tool.md) | New Chats get the next-step card through a small MCP tool of our own | Accepted | 2026-12-23 |
| [0028](0028-3d-crew-robots-from-one-renderer.md) | The Crew robots are 3D, drawn from code by one shared renderer; the flat ones stay as a setting | Accepted; flat robots removed by [0031](0031-only-the-3d-crew-robots.md) | 2026-12-23 |
| [0029](0029-3d-robots-keep-the-flat-ones-character.md) | The 3D robots are the flat ones made solid: cartoon look, three gags per status | Accepted | 2026-12-23 |
| [0030](0030-round-subagent-robots-in-the-status-colours.md) | Subagent robots are round, and show Thinking or Running in the main agent's colours | Accepted | 2026-12-23 |
| [0031](0031-only-the-3d-crew-robots.md) | Only the 3D Crew robots; the flat ones are removed | Accepted | 2026-12-24 |
| [0032](0032-one-setup-script-windows-and-macos.md) | One setup script for Windows and macOS; no installer program | Accepted; "no installer program" superseded by [0041](0041-release-bundles-with-their-own-node.md); macOS run by contributors, parts unconfirmed | 2026-12-24 |
| [0033](0033-update-button-checks-by-itself-installs-on-a-click.md) | Crewdeck looks for updates by itself and installs them on a click | Accepted; installing by itself can be turned on: [0042](0042-updates-install-by-themselves-when-asked-signed.md) | 2026-12-24 |
| [0034](0034-the-dashboard-has-a-key-and-the-hook-checks-the-server.md) | The dashboard has a key, and the hook checks that it talks to Crewdeck | Accepted | 2026-12-25 |
| [0035](0035-an-approval-covers-what-was-shown.md) | An approval covers what was shown | Accepted | 2026-12-25 |
| [0036](0036-own-colours-as-a-style-sheet-over-the-defaults.md) | The user's colours are a small style sheet over the defaults | Accepted | 2026-12-25 |
| [0037](0037-crew-themes-are-data-from-github.md) | Crew themes are data from other people's repositories, checked before they are installed | Accepted | 2026-12-25 |
| [0038](0038-languages-with-the-english-text-as-the-key.md) | Languages: the English text is the key, one JSON file per language, no package | Accepted | 2026-12-25 |
| [0039](0039-a-crew-theme-is-rebuilt-before-it-is-read.md) | A Crew theme is rebuilt from known, checked fields before the 3D reader gets it; two crashes bring the robots back | Accepted | 2026-12-25 |
| [0040](0040-raw-hook-data-in-its-own-table.md) | The raw hook data has its own table and is kept for 3 days | Accepted | 2026-12-26 |
| [0041](0041-release-bundles-with-their-own-node.md) | Release bundles with their own Node.js, beside the git clone | Accepted; not yet run on a real Mac or on Linux | 2026-12-26 |
| [0042](0042-updates-install-by-themselves-when-asked-signed.md) | Updates may install by themselves, when quiet, and a release must be signed | Accepted; release key not yet made | 2026-12-26 |
| [0043](0043-linux-through-freedesktop-tools.md) | Linux through the freedesktop tools, without a tray icon | Accepted; not yet run on a real Linux desktop | 2026-12-26 |
| [0044](0044-office-view-with-the-crew-characters.md) | An Office view: the sessions at desks in a 3D room, drawn by the Crew characters | Accepted; not yet watched in a running window | 2026-12-30 |
