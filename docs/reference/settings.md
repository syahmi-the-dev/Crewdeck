# Settings reference

Sources: `DEFAULT_SETTINGS` in [shared/types.ts](../../shared/types.ts), limits in
[settings.ts](../../server/utils/settings.ts). Stored as one JSON row (`key = 'app'`) in the `settings` table.
Changed in the dashboard (Settings modal or `/settings`) through `PUT /api/settings`.

| Key | Default | Allowed | Meaning |
|---|---|---|---|
| `showCost` | `false` | boolean | Show an "API-equivalent estimate" of cost next to tokens. Off because a subscription plan is not billed per token. |
| `storePrompts` | `true` | boolean | Store masked prompts and conversation text. |
| `unresponsiveMinutes` | `10` | 1–240 | Working with no event and no open tool for this long: Unresponsive. |
| `idleMinutes` | `30` | 1–1440 | Your turn for this long: Idle. |
| `retentionDays` | `30` | 1–3650 | Events, messages and reply files older than this are deleted. The full hook data of an event goes after 3 days (`RAW_DAYS` in [shared/types.ts](../../shared/types.ts)), or sooner when this is shorter. |
| `backupEvery` | `day` | `off`, `day`, `week` | How often [backup.ts](../../server/utils/backup.ts) copies the database (Settings → Data → Backup). A copy that was due while Crewdeck was off is made within minutes of the next start. |
| `backupHour` | `12` | 0–23 | The full hour from which that day's copy is due (local time). |
| `backupKeep` | `3` | 1–30 | How many copies stay. Only copies this Crewdeck made in the current folder are deleted. |
| `backupFolder` | `""` | a local absolute path | Where copies go; `""` = `backups` in the data folder. Network paths are refused, as in the code panel. |
| `remoteApproval` | `false` | boolean | Approve or deny permission requests from the browser. |
| `remoteApprovalSeconds` | `60` | 10–300 | How long the hook waits for a browser decision in Terminal or unknown sessions. |
| `remoteApprovalLong` | `true` | boolean | IDE and Desktop sessions wait up to 1 hour for a browser decision. |
| `replyFromBrowser` | `false` | boolean | Experiment: reply to an idle session from the browser (Stop `--wake`). |
| `showDiffs` | `true` | boolean | The panel's conversation shows each Write/Edit as a red/green diff (Claude Code's `structuredPatch` from the transcript, masked, never stored). Off: line counts only. |
| `windowsAlerts` | `true` | boolean | Desktop notifications from the server when a session needs you: Needs approval (stays on screen until dismissed) and Failed. On Windows, clicking one opens the dashboard on that session. Windows and macOS. See [alerts.ts](../../server/utils/alerts.ts). |
| `alertYourTurn` | `false` | boolean | Also notify when a turn finishes (Your turn). Only with `windowsAlerts`. |
| `gitCommits` | `30` | 5–500 (rounded) | Code panel → Git lists this many of the current branch's newest commits (Settings → Status timers). |
| `reminderMinutes` | `10` | 0–240 (rounded) | Notify again every this many minutes while a session still waits in Needs approval, Failed or Your turn, at most 3 times per wait. `0` = no reminders. Only with `windowsAlerts`. Your turn is reminded only with `alertYourTurn`. |
| `trayIcon` | `true` | boolean | Windows: an icon beside the clock with the number of chats that need you (`scripts/tray.mjs`). Takes effect within seconds. |
| `usageWarnPercent` | `90` | 0–100 (rounded) | Notification when the 5-hour window, the week or a model's week reaches this much of the plan limit, once per window (needs `windowsAlerts`). `0` = off. |
| `checkUpdates` | `true` | boolean | Look for a newer Crewdeck 10 s after the start and once a day (`git fetch`; a release bundle: GitHub's releases API). Off: only **Check now** looks (Settings → Data). |
| `autoUpdate` | `false` | boolean | Install a newer version by itself when no session is Thinking, Running tool, Waiting on subagent or Needs approval (checked every minute; once per version). Needs `checkUpdates`. Only a release bundle does it, and only when `scripts/release.mjs` has a release key; in a git clone the switch is off and says why ([ADR 0042](../explanation/decisions/0042-updates-install-by-themselves-when-asked-signed.md)). |
| `language` | `en` | `en`, `id`, `ms`, `zh-CN` | Language of the desktop notifications. The page sets it when a language is chosen in a browser; the page's own language stays in that browser. |
| `newChatModel`, `newChatEffort` | `last` | `last`, `default`, a model / `low` … `max` | What the New chat window opens with (Settings → General): as in the last new chat, Claude Code's own default, or a fixed one. Chats that exist keep theirs. |
| `crewTheme`, `crewSubagentTheme` | `""` | id of an installed theme | Who acts for main agents and for subagents (robot button in the top bar). `""` = the robots; `random` = every chat and every subagent its own, drawn from its id (`crewDraw`), so it never changes by itself. Set through `PUT /api/crew-themes/current`, not here. |
| `pricing` | see below | per family | Prices in USD per million tokens, for the cost estimate. |

## Default prices

API list prices of the newest model in each family, read on 2026-12-14. Older models in a family cost more.

| Family | Input | Output | Cache write 5 min | Cache write 1 h | Cache read |
|---|---|---|---|---|---|
| fable | 8 | 40 | 10 | 16 | 0.2 |
| opus | 4 | 20 | 5 | 8 | 0.2 |
| sonnet | 2 | 10 | 2.5 | 4 | 0.1 |
| haiku | 0.1 | 0.5 | 0.125 | 0.2 | 0.01 |

A saved family without `cacheRead` (saved before cache prices existed) is replaced by the defaults.

## Reset

**Reset this section** (at the bottom of the window) puts the open section back to its defaults. Settings of the table above go back in the form: Save keeps
it, Discard undoes it. What this browser keeps (General, Colours, Shortcuts) changes at once, with an Undo for a few seconds. The language stays. The Crew
themes are not part of it: choose Robot in their own window.

## Not in this table

- Settings → Claude Code stores nothing: it reads what Claude Code loads in a folder each time
  (`GET /api/claude/inventory`, [http-api.md](http-api.md)).
- The Stop control is an install option, not a setting: `node hooks/install.mjs --stop`. See
  [hook-and-installer.md](hook-and-installer.md).
- The last backup (time, file, size, error, names of the copies made) is in the `settings` table under the key `backup`.
- Plan usage limits are stored in the `settings` table under the key `limits`, but are readings, not settings.
  So is `context_window`: the context window and auto-compact point a New Chat last got from Claude Code
  (`get_context_usage`), used for the gauge of sessions that only have their transcript.
- Browser-local (localStorage, Settings → General): language (`observer:language`: `en` default, `id`, `ms`, `zh-CN`; a change loads the page again), theme, colours (`observer:colors`, Settings → Colours), tips above the message box (`observer:tips`: `off` = none), notifications (`observer:notify`), Crew sounds (`observer:crew-sounds`: off by default, Crew theme window), Chat look
  (`observer:bubbles`: on = like Claude Desktop, the default; `off` = like the Claude Code terminal) and Claude's thinking (`observer:thinking`: `all` default,
  `reply` = only thinking whose next line is a reply to you, `none`). Display only; no effect on tokens.
  Browser notifications need a dashboard window open; the Windows notifications above (`windowsAlerts`) come from the
  server. You never get both: the browser stays silent while Windows shows the server's, or while the window is in front.
