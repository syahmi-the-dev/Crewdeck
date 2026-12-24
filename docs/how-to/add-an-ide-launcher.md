# How to add an IDE to "Open in IDE"

Use this to make the session panel's ⋯ → **Open in IDE** work with an IDE other than the Antigravity IDE, VS Code
and Cursor ([ADR 0020](../explanation/decisions/0020-open-in-ide-antigravity-only.md)). On Windows it is a command-line launcher (`IDE_LAUNCHERS`), on macOS an app name (`MAC_IDES`).

The IDE needs a command-line launcher that, run as `<launcher> .` in a folder, opens that folder's window (or focuses
it when it is already open). VS Code-style editors ship one (`code.cmd`, for example).

1. Open [server/utils/open.ts](../../server/utils/open.ts) and find `IDE_LAUNCHERS`.
2. Add an entry: a `name` (shown in the "Opened in …" toast), the `source` its sessions have (`detectSource()` in
   [hook.mjs](../../hooks/hook.mjs), with a case in `scripts/hookSource.test.mjs`) and a `paths` function that returns the full
   paths its launcher may have. `inPrograms()` gives the user's and the computer's program folder. Never build a path from
   anything the browser sends:

   ```ts
   { name: 'My IDE', source: 'My IDE', paths: () => inPrograms('My IDE', 'bin', 'myide.cmd') },
   ```

   The session's own IDE is tried first, then the entries in order; the first launcher that exists wins.
3. If your IDE's launcher doesn't follow the `<launcher> .` convention, change `openIde()` for that entry only, and
   keep the folder as the working directory (`cwd`), not as text on the command line.
4. Add your IDE to the 422 message in `openIde()`.

## Check it worked

1. Build and start a throwaway server ([test-a-change.md](test-a-change.md)), or rebuild the live one with `start.cmd`.
2. Open a session whose folder is on a local drive, then ⋯ → **Open in IDE**. The IDE opens that folder, and the toast
   says "Opened in <name>".
3. Rename the launcher temporarily (or test on a machine without it): the next entry is used, or the toast shows
   "Not opened" with the 422 message.

## Related

- [http-api.md](../reference/http-api.md) (`POST /api/sessions/:id/open`) ·
  [privacy-and-security.md](../explanation/privacy-and-security.md#programs-the-server-starts-on-the-host)
