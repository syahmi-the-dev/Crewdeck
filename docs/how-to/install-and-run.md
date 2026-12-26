# How to install and run Crewdeck for real

Use this to watch your own Claude Code sessions and start New Chats from the dashboard. For Windows, macOS and Linux
(macOS: [written without a Mac](../explanation/decisions/0032-one-setup-script-windows-and-macos.md); Linux:
[written without a Linux desktop](../explanation/decisions/0043-linux-through-freedesktop-tools.md); neither run yet).
The files end in `.cmd` on Windows and `.command` on macOS and Linux; the steps name the Windows ones. The server runs on that machine directly (no Docker).

1. Stop anything else on port 4317 (the hook reports there). If the older Docker version still runs:
   `docker compose down` in its folder.
2. Run the one-time setup from the repository folder:

   ```bat
   install.cmd
   ```

   The file itself only makes sure Node.js is there in a version that works (22.22.3+, 24.15+ or 26+), and offers to
   install it with winget (macOS: Homebrew). The rest is [scripts/setup.mjs](../../scripts/setup.mjs): it offers to
   install Claude Code when `claude` is missing, stops when Crewdeck runs from this folder or the path has an
   apostrophe (Nuxt cannot build there), runs `npm ci` (`.npmrc` skips install scripts: better-sqlite3 would try to compile), installs the hook
   (`node hooks\install.mjs`: merges entries into `~/.claude/settings.json`, keeps a backup, writes `.env` with the
   token and port), builds the app, and adds a **Crewdeck** shortcut to the Start menu and the desktop (macOS: `~/Applications/Crewdeck.app`, a script that
   carries the terminal's `PATH`, because Finder starts apps without it; its log is `~/Library/Logs/Crewdeck.log`).
   `--no-shortcut` skips that.
   Other arguments go to the hook installer: `install.cmd --stop` also allows Stop from the dashboard. It makes every tool call
   wait about 75 ms; see [ADR 0007](../explanation/decisions/0007-stop-at-next-tool-call.md).
3. Start it: double-click the shortcut, or run `start.cmd`. This runs [scripts/desk.mjs](../../scripts/desk.mjs),
   which:
   - reads `.env` (no `.env` yet: it tells you to run `install.cmd`);
   - builds first when there is no build or the source (`app/`, `server/`, `shared/`, `public/`, `nuxt.config.ts`,
     `package-lock.json`) is newer than `.output`;
   - starts the chat host on `127.0.0.1:4316` (it runs New Chats, so they outlive a server restart;
     `OBSERVER_DESK_HOST_PORT` changes the port);
   - starts the server on `127.0.0.1:4317` with its data in `%LOCALAPPDATA%\the-observer\data` (macOS: `~/Library/Application Support/the-observer/data`; unless
     `OBSERVER_DATA_DIR` is set);
   - opens the dashboard in its own app window with its own browser profile: Edge on Windows; Chrome, Edge, Brave or
     Chromium on macOS (none of them: the default browser, and `Crewdeck.app` runs in Terminal so it can be stopped);
     on Linux the first of Chrome, Chromium, Edge or Brave on the `PATH`, else the default browser (`xdg-open`).
     Linux data goes to `~/.local/share/the-observer/data` (`$XDG_DATA_HOME`), the menu entry to
     `~/.local/share/applications/crewdeck.desktop`. Notifications need `notify-send` (libnotify), Choose folder needs
     `zenity` or `kdialog`, opening files needs `xdg-open` (xdg-utils); there is no tray icon.

   **Closing that window stops the server and ends every New Chat it started** (macOS: Cmd+Q does; the red button only
   closes the window). Hook events sent while it is closed
   wait in `~/.the-observer/spool.jsonl` and are read at the next start.

   | Flag | Effect |
   |---|---|
   | `start.cmd --no-window` | Server only. Prints the URL; Ctrl+C stops it. |
   | `start.cmd --build` | Rebuild first, even if the build looks up to date. |

4. New sessions appear on their first event; sessions already open appear on their next one.

## From a release bundle instead of a clone

A bundle ([ADR 0041](../explanation/decisions/0041-release-bundles-with-their-own-node.md)) is the app already built,
with its own Node.js in `runtime/`: no Git, no Node.js to install, no `npm ci`, no build.

1. Unpack `crewdeck-<version>-<os>-<arch>` (`.zip` on Windows, `.tar.gz` elsewhere) into a folder of your own, best
   one without spaces in its path (Windows: see the hook command in the
   [reference](../reference/hook-and-installer.md#installmjs)).
2. Run `install.cmd` (macOS and Linux: `./install.command`). It finds `crewdeck-bundle.json` and does only the Claude
   Code check, the hook (written with the bundle's `runtime` Node.js) and the shortcuts.
3. Start it as above. There is no `update` file: Settings → General → Updates finds newer releases on GitHub and
   installs one on a click (no Rebuild and restart: a bundle has no source). By hand: unpack the new version and run its
   install file; your history and settings stay in the data folder.

To make a bundle: `npm ci`, then `node scripts/bundle.mjs` on the system it is for. Options and contents:
[hook and installer reference](../reference/hook-and-installer.md#release-bundles).

## Day to day

| Task | Command |
|---|---|
| Deploy a code change | Settings → General → **Rebuild and restart**: builds beside the running app, then restarts the server (about 2 s offline); New Chats keep running. A change to `scripts/deskHost.mjs` or `scripts/desk.mjs` needs a full restart: close the window and run `start.cmd` again (it rebuilds when the source changed). |
| Update the installed hook (after `hooks/` changed) | `node hooks/install.mjs` |
| Get the newest version | **Update** in the navbar (shown when there is one) or Settings → General → Updates: the running app stays up until the new build is ready ([ADR 0033](../explanation/decisions/0033-update-button-checks-by-itself-installs-on-a-click.md)). If Crewdeck does not start: `update.cmd` (`git pull --ff-only`, then the install steps; close Crewdeck first). |
| Move the folder | Run `install.cmd` again (it is safe to repeat) |
| Wipe all recorded data | Close the window, then delete `observer.db` in `%LOCALAPPDATA%\the-observer\data` |
| Choose when and where the database is backed up | Settings → Data → Backup |
| Go back to a backup | Close the window. Move `observer.db`, `observer.db-wal` and `observer.db-shm` out of `%LOCALAPPDATA%\the-observer\data`, put the copy there, name it `observer.db`, and start Crewdeck |
| Uninstall | `uninstall.cmd`: removes the hook and the shortcuts of this folder; deletes the history only when you type `delete`. Only the hook: `node hooks/install.mjs --uninstall` |

## Turn on the optional features

In Settings: **Approve from the browser** and **Reply from the browser** (experiment). Both are off by default.

Settings → **Alerts**: desktop notifications for Needs approval and Failed are on by default, with a reminder every 10
minutes (up to 3) while a session still waits. Turn on **Also when a turn finishes** for Your turn, and press **Send a
test notification** to check that they show. They come from the server, so they also arrive while the
dashboard window is minimised; closing the `start.cmd` window stops the server, and with it the notifications.

## Check it worked

- The window shows the Live board, and `http://127.0.0.1:4317/api/hello` answers with the name Crewdeck.
- Another browser shows "not signed in" until you choose Settings → General → **Open in my browser**.
- Start any Claude Code session: it appears on the Live board.
- Click **New chat** in the navbar (Ctrl+Shift+O), pick a folder and send a short message: a session marked Crewdeck appears.

## Related

- [hook-and-installer.md](../reference/hook-and-installer.md) · [remote-control.md](../explanation/remote-control.md)
- [ADR 0013](../explanation/decisions/0013-run-on-the-windows-host.md): why it runs on the host, not in Docker
