# How to add an IDE to "Open in IDE"

Use this to make the session panel's ⋯ → **Open in IDE** work with an IDE other than the Antigravity IDE, the only one
supported so far ([ADR 0020](../explanation/decisions/0020-open-in-ide-antigravity-only.md)). On Windows it is a command-line launcher (`IDE_LAUNCHERS`), on macOS an app name (`MAC_IDES`).

The IDE needs a command-line launcher that, run as `<launcher> .` in a folder, opens that folder's window (or focuses
it when it is already open). VS Code-style editors ship one (`code.cmd`, for example).

1. Open [server/utils/open.ts](../../server/utils/open.ts) and find `IDE_LAUNCHERS`.
2. Add an entry: a `name` (shown in the "Opened in …" toast) and a `path` function that returns the launcher's full
   path, or `null` when it can't be built (for example a missing environment variable). Build the path from
   environment variables such as `LOCALAPPDATA` or `ProgramFiles` with `join()`, never from anything the browser sends:

   ```ts
   { name: 'My IDE', path: () => process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'My IDE', 'bin', 'myide.cmd') : null },
   ```

   Entries are tried in order and the first launcher that exists wins, so put the new one after the Antigravity IDE
   unless it should be preferred.
3. If your IDE's launcher doesn't follow the `<launcher> .` convention, change `openIde()` for that entry only, and
   keep the folder as the working directory (`cwd`), not as text on the command line.
4. Update the 422 message in `openIde()`, which names the path it looked for, if it should mention your IDE.

## Check it worked

1. Build and start a throwaway server ([test-a-change.md](test-a-change.md)), or rebuild the live one with `start.cmd`.
2. Open a session whose folder is on a local drive, then ⋯ → **Open in IDE**. The IDE opens that folder, and the toast
   says "Opened in <name>".
3. Rename the launcher temporarily (or test on a machine without it): the next entry is used, or the toast shows
   "Not opened" with the 422 message.

## Related

- [http-api.md](../reference/http-api.md) (`POST /api/sessions/:id/open`) ·
  [privacy-and-security.md](../explanation/privacy-and-security.md#programs-the-server-starts-on-the-host)
