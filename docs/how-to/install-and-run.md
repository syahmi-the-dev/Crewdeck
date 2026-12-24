# How to install and run Crewdeck for real

Use this to watch your own Claude Code sessions and start New Chats from the dashboard. Assumes Windows, Node
22.22.3+, 24.15+ or 26+ and Claude Code (`claude`) on `PATH`, signed in. The server runs on that machine directly (no Docker).

1. Stop anything else on port 4317 (the hook reports there). If the older Docker version still runs:
   `docker compose down` in its folder.
2. Run the one-time setup from the repository folder:

   ```bat
   install.cmd
   ```

   It checks that `node` and `claude` are on `PATH`, runs `npm install` (`.npmrc` skips install scripts: better-sqlite3 would try to compile), installs the hook
   (`node hooks\install.mjs`: merges entries into `~/.claude/settings.json`, keeps a backup, writes `.env` with the
   token and port), builds the app, and adds **Crewdeck** shortcut to the Start menu and the desktop.
   Arguments go to the installer: `install.cmd --stop` also allows Stop from the dashboard. It makes every tool call
   wait about 75 ms; see [ADR 0007](../explanation/decisions/0007-stop-at-next-tool-call.md).
3. Start it: double-click the shortcut, or run `start.cmd`. This runs [scripts/desk.mjs](../../scripts/desk.mjs),
   which:
   - reads `.env` (no `.env` yet: it tells you to run `install.cmd`);
   - builds first when there is no build or the source (`app/`, `server/`, `shared/`, `public/`, `nuxt.config.ts`,
     `package-lock.json`) is newer than `.output`;
   - starts the chat host on `127.0.0.1:4316` (it runs New Chats, so they outlive a server restart;
     `OBSERVER_DESK_HOST_PORT` changes the port);
   - starts the server on `127.0.0.1:4317` with its data in `%LOCALAPPDATA%\the-observer\data` (unless
     `OBSERVER_DATA_DIR` is set);
   - opens the dashboard in its own Edge app window, with its own Edge profile.

   **Closing that window stops the server and ends every New Chat it started.** Hook events sent while it is closed
   wait in `~/.the-observer/spool.jsonl` and are read at the next start.

   | Flag | Effect |
   |---|---|
   | `start.cmd --no-window` | Server only. Prints the URL; Ctrl+C stops it. |
   | `start.cmd --build` | Rebuild first, even if the build looks up to date. |

4. New sessions appear on their first event; sessions already open appear on their next one.

## Day to day

| Task | Command |
|---|---|
| Deploy a code change | Settings → General → **Rebuild and restart**: builds beside the running app, then restarts the server (about 2 s offline); New Chats keep running. A change to `scripts/deskHost.mjs` or `scripts/desk.mjs` needs a full restart: close the window and run `start.cmd` again (it rebuilds when the source changed). |
| Update the installed hook (after `hooks/` changed) | `node hooks/install.mjs` |
| Move the folder or pull big changes | Run `install.cmd` again (it is safe to repeat) |
| Wipe all recorded data | Close the window, then delete `observer.db` in `%LOCALAPPDATA%\the-observer\data` |
| Remove the hooks | `node hooks/install.mjs --uninstall`, then delete the two shortcuts |

## Turn on the optional features

In Settings: **Approve from the browser** and **Reply from the browser** (experiment). Both are off by default.

Settings → **Alerts**: Windows notifications for Needs approval and Failed are on by default, with a reminder every 10
minutes (up to 3) while a session still waits. Turn on **Also when a turn finishes** for Your turn, and press **Send a
test notification** to check that Windows shows them. They come from the server, so they also arrive while the
dashboard window is minimised; closing the `start.cmd` window stops the server, and with it the notifications.

## Check it worked

- The window shows the Live board, and `http://127.0.0.1:4317/api/health` answers OK.
- Start any Claude Code session: it appears on the Live board.
- Click **New chat** in the navbar (Ctrl+Shift+O), pick a folder and send a short message: a Desk session appears.

## Related

- [hook-and-installer.md](../reference/hook-and-installer.md) · [remote-control.md](../explanation/remote-control.md)
- [ADR 0013](../explanation/decisions/0013-run-on-the-windows-host.md): why it runs on the host, not in Docker
