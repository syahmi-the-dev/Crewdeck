# Crewdeck: contributor documentation

Crewdeck is a local dashboard that shows every Claude Code agent running on one machine: what
each is doing, whether it needs you, its subagents, tool calls and token usage. It can also start and drive Claude Code
chats itself (New Chat, "Desk chats"), show and edit the files a session works on (the code panel), and alert you
with Windows notifications when a session waits for you. These docs are for contributors who
know TypeScript and Node but are new to this codebase, Claude Code hooks or Nuxt. They record how it works and why it
was built this way.

The docs follow the [Diataxis](https://diataxis.fr/) framework: four kinds of page, each for a different need.

| If you want to … | Read |
|---|---|
| learn by doing | [Tutorials](#tutorials) |
| get a task done | [How-to guides](#how-to-guides) |
| look something up | [Reference](#reference) |
| understand why | [Explanation](#explanation) and [Decisions](explanation/decisions/README.md) |

New here? Do the tutorial, then read [architecture.md](explanation/architecture.md) and the
[decision records](explanation/decisions/README.md).

## Tutorials

| Page | You will |
|---|---|
| [01. Run Crewdeck with simulated sessions](tutorials/01-first-run-with-simulated-sessions.md) | Start a dev server, fill it with simulated agents, and explore one session |

## How-to guides

| Page | Goal |
|---|---|
| [Install and run](how-to/install-and-run.md) | Watch your own Claude Code sessions (hook + host server) |
| [Test a change](how-to/test-a-change.md) | Quick checks and the full check on a throwaway server |
| [Add an API endpoint](how-to/add-an-api-endpoint.md) | Add a route with the right guard |
| [Add a database column](how-to/add-a-database-column.md) | Store something new without migration files |
| [Change the UI](how-to/change-the-ui.md) | UI rules, icons, Crew robots, packages |
| [Make a Crew theme](how-to/make-a-crew-theme.md) | Your own 3D character in place of the robots: repository name, files, good movement, checks, the theme list, a brief for your own AI agent |
| [Translate Crewdeck](how-to/translate-crewdeck.md) | Correct a translation, translate new texts, add a language |
| [Add a Desk control request](how-to/add-a-desk-control-request.md) | Make a New Chat do something new over Claude Code's stdio control protocol |
| [Add an IDE to "Open in IDE"](how-to/add-an-ide-launcher.md) | Make the session panel open another IDE than the Antigravity IDE |
| [Publish a release](how-to/publish-a-release.md) | The release key (once), then a tag that builds, signs and publishes the bundles |
| [Update the docs](how-to/update-the-docs.md) | Keep these docs true, with or without the docs-keeper skill |

## Reference

| Page | Covers |
|---|---|
| [Hook events](reference/hook-events.md) | Every Claude Code hook and what it does to the dashboard |
| [HTTP API](reference/http-api.md) | Every route and its guard |
| [Status model](reference/status-model.md) | Session and subagent statuses, timers |
| [Database](reference/database.md) | SQLite tables and storage rules |
| [Settings](reference/settings.md) | Every setting, default and allowed range; default prices |
| [Hook and installer](reference/hook-and-installer.md) | Installer flags, hook modes, files, environment variables |
| [Implementation notes](reference/implementation-notes.md) | How each feature is built, area by area, and what every file does (moved from CLAUDE.md) |

## Explanation

| Page | Answers |
|---|---|
| [Architecture](explanation/architecture.md) | How an event travels from Claude Code to the browser |
| [Controlling Claude from the dashboard](explanation/remote-control.md) | How approve, stop and reply work, and their limits |
| [Privacy and security](explanation/privacy-and-security.md) | What is stored, what is not, and who may call what |
| [Lessons learned](explanation/lessons-learned.md) | Traps already hit, and what each taught |
| [History](explanation/history.md) | How the project grew, what is verified, what is not built |
| [Decision records](explanation/decisions/README.md) | Why each major choice was made (33 records) |

## Other sources

- [CLAUDE.md](../CLAUDE.md): the guide for AI agents working in this repo (rules, gotchas, map). The docs must not contradict it.
- [README.md](../README.md): short user-facing overview.
- [skills/docs-keeper](../skills/docs-keeper/SKILL.md): the rules and templates these docs are written with.

## Change map

Which pages describe which code. The docs-keeper skill uses it to update only the pages a change affects.

| Changed | Pages to check |
|---|---|
| `hooks/hook.mjs`, `hooks/install.mjs` | reference/hook-and-installer.md, reference/hook-events.md, explanation/remote-control.md |
| `server/adapters/**` | reference/hook-events.md |
| `server/api/**`, `server/utils/auth.ts` | reference/http-api.md, explanation/privacy-and-security.md, how-to/add-an-api-endpoint.md |
| `server/utils/db.ts` | reference/database.md, how-to/add-a-database-column.md |
| `shared/types.ts` (settings), `server/utils/settings.ts` | reference/settings.md |
| `server/utils/backup.ts`, `server/api/backup.*.ts` | reference/settings.md, reference/http-api.md, explanation/privacy-and-security.md, how-to/install-and-run.md |
| `server/utils/reducer.ts`, `server/plugins/observer.ts`, `app/utils/status.ts` | reference/status-model.md, explanation/architecture.md; colours: how-to/change-the-ui.md |
| `server/utils/mask.ts`, `server/api/files/**`, anything that stores text | explanation/privacy-and-security.md |
| `server/utils/replies.ts` | explanation/remote-control.md |
| `server/utils/limits.ts`, `server/api/limits/**`, `UsageLimits.vue` | reference/implementation-notes.md (§4), reference/http-api.md |
| `server/utils/alerts.ts`, `server/api/alerts/**` | reference/settings.md, reference/status-model.md, reference/http-api.md, explanation/architecture.md, explanation/privacy-and-security.md, how-to/test-a-change.md, explanation/decisions/0019 |
| `server/utils/open.ts`, `server/api/sessions/[id]/open.post.ts` | reference/http-api.md, explanation/privacy-and-security.md, how-to/add-an-ide-launcher.md, explanation/decisions/0020 |
| `server/utils/desk.ts`, `server/utils/deskHost.ts`, `scripts/deskHost.mjs`, `shared/remoteLink.ts`, `server/api/desk/**` | reference/http-api.md, explanation/architecture.md, explanation/remote-control.md, how-to/add-a-desk-control-request.md, reference/hook-events.md (driver events), explanation/decisions/0015, 0018, 0022 and 0023 |
| `server/utils/claudeConfig.ts`, `server/api/claude/**`, `app/components/ClaudeSetup.vue`, `app/components/DeskMcp.vue` | reference/http-api.md, explanation/architecture.md, explanation/privacy-and-security.md, explanation/decisions/0021 |
| `server/utils/git.ts`, `server/api/git/**`, `app/components/CodeGit.vue` | reference/http-api.md, explanation/architecture.md |
| `server/utils/code.ts`, `server/api/code/**`, `server/utils/folders.ts`, `server/utils/files.ts` | reference/http-api.md, explanation/privacy-and-security.md |
| `server/utils/views.ts` | reference/http-api.md (response shapes), reference/status-model.md |
| `app/**`, `nuxt.config.ts`, `public/**` | how-to/change-the-ui.md, tutorials (if a screen the tutorial shows changed) |
| `app/composables/useTriage.ts`, `app/components/TriageHelp.vue` | how-to/change-the-ui.md (keyboard keys), explanation/architecture.md |
| `app/app.vue`, `app/utils/format.ts` (`waitingFor`) | reference/status-model.md (title count, waiting time) |
| `scripts/**` (`desk.mjs`, `reducer.test.mjs`, `desk.test.mjs`, `deskStart.test.mjs`, `deskHost.test.mjs`, `remoteControl.test.mjs`, `stopPause.test.mjs`), `update.test.mjs`, `server/utils/restart.ts`, `server/utils/update.ts`, `server/api/server/**`, `UpdateButton.vue`, `ServerRestart.vue`, `start`, `install`, `update` and `uninstall` (`.cmd`, `.command`), `scripts/setup.mjs`, `scripts/paths.mjs`, `package.json` | how-to/test-a-change.md, how-to/install-and-run.md, explanation/decisions/0032 and 0033; `stopPause.test.mjs` results also explanation/history.md (Verified) and explanation/remote-control.md |
| `app/components/ModelView.vue`, `previewKind` in `shared/types.ts` | reference/implementation-notes.md, explanation/decisions/0025 |
| `app/components/SessionInspector.vue` (message box), `ModelMenu.vue`, `ContextGauge.vue`, `ChatLine.vue`, `ToolGroup.vue` | reference/implementation-notes.md (§4c), explanation/decisions/0026 |
| `scripts/nextStepMcp.mjs`, `NextStepCard.vue`, `AnsweredQuestions.vue` | reference/implementation-notes.md (§4c, §6), explanation/decisions/0027 |
| `shared/crewTheme.ts`, `server/utils/crewThemes.ts`, `app/lib/crewPuppet.ts`, `crew-themes.json`, `scripts/crew-theme*.mjs`, `scripts/crewPictures.page.ts` | how-to/make-a-crew-theme.md, explanation/decisions/0037 |
| `shared/crewTheme.ts` (what a theme may hold), `app/lib/themeGuard.ts` | how-to/make-a-crew-theme.md, explanation/privacy-and-security.md, explanation/decisions/0039 |
| `app/utils/i18n.ts`, `shared/serverTexts.ts`, `app/locales/**`, `scripts/i18n.mjs` | how-to/translate-crewdeck.md, explanation/decisions/0038 |
| `app/components/OfficeView.vue`, `app/lib/office.ts`, `app/lib/officeLayout.ts` | reference/implementation-notes.md (§6), explanation/decisions/0044 |
| `app/lib/robot.ts`, `robotMoves.ts`, `CrewBot.vue` | how-to/change-the-ui.md, reference/implementation-notes.md (§6), explanation/decisions/0028 to 0031 |
| `app/composables/useFileDrop.ts`, `app/utils/attachments.ts`, `AttachmentDrafts.vue`, `NewChatButton.vue` | reference/implementation-notes.md (§4c), how-to/change-the-ui.md |
| `.github/workflows/release.yml`, `scripts/sign-release.mjs`, `autoInstallUpdate` in `server/utils/update.ts` | how-to/publish-a-release.md, reference/settings.md, explanation/decisions/0042 |
| `scripts/bundle.mjs`, `scripts/release.mjs`, `scripts/releaseUpdate.test.mjs`, `crewdeck-bundle.json` checks in `setup.mjs`, `hooks/install.mjs`, `scripts/desk.mjs`, `server/utils/update.ts`, `server/utils/restart.ts` | reference/hook-and-installer.md (Release bundles), how-to/install-and-run.md, explanation/decisions/0041 |
| `server/utils/linux.ts`, `scripts/paths.mjs` (Linux) | how-to/install-and-run.md, README.md (On Linux), explanation/decisions/0043 |
| `LICENSE` | none (README.md links it) |
| `skills/**` | how-to/update-the-docs.md, skills/README.md |
| any feature change (§4 hooks, §4c New Chat, §4d alerts, §6 files) | reference/implementation-notes.md, the section for that area |
| `CLAUDE.md` | any page that repeats the changed fact |

## Docs state

| | |
|---|---|
| Written with | docs-keeper 1.2.1 |
| Checked against commit | d94587b (2026-12-25) |
| Uncommitted changes included | no |
