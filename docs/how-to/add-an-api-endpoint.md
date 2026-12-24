# How to add an API endpoint

Use this when the dashboard or the hook needs a new route.

1. Create a file under [server/api/](../../server/api/) named by path and method, for example
   `server/api/sessions/[id]/pin.post.ts`. Nitro routes it automatically. Start it with a one-line comment that says
   which screen calls it and what it does.
2. Pick the guard from [auth.ts](../../server/utils/auth.ts) by who calls it and what it does:

   | Caller and effect | Guard | Examples |
   |---|---|---|
   | The hook | `requireHookToken(event)` | `events.post.ts`, `replies/next.get.ts` |
   | The dashboard, and it changes what Claude does or writes anything (database, files, settings of a chat), or opens something on this machine | `requireDashboardOrigin(event)` | `desk/start.post.ts`, `code/file.put.ts`, `projects/hide.post.ts`, `folders/pick.post.ts` |
   | The dashboard, and it reads from this machine beyond the dashboard's own state: files, folders, transcripts, Claude Code's settings, or a `claude` probe | `requireDashboardRead(event)` | `code/file.get.ts`, `sessions/[id].get.ts`, `desk/models.get.ts`, `desk/default-mode.get.ts` |

   `requireDashboardOrigin` needs a loopback Host and a same-origin `Origin` header. Browsers send `Origin` on POST,
   PUT and DELETE, but not on a plain same-origin GET, so use it on those methods only. `requireDashboardRead` needs a loopback
   Host and refuses a request the browser marks as coming from another site (`Sec-Fetch-Site`), so plain GETs from
   the page pass. Call the guard on the first line of the handler.
3. Validate the input: read it with `readBody` or `getQuery`, turn it into the type you expect, and throw
   `createError({ statusCode: 400, statusMessage: '…' })` for anything else. A route that acts on a running New Chat
   throws 409 when the chat is not running (see `alive()` in [desk.ts](../../server/utils/desk.ts)).
4. Keep the handler short: put the logic in a function in [server/utils/](../../server/utils/) (Nitro auto-imports
   it), as `desk/btw.post.ts` calls `askBtw()`.
5. Mask every string you store with [mask.ts](../../server/utils/mask.ts). Never store file contents.
6. If the change must reach open pages, publish it the way existing routes do (for example `publishSession(id)`).
7. Put shared request and response types in [shared/types.ts](../../shared/types.ts).
8. Add the route to [http-api.md](../reference/http-api.md) (or run the docs-keeper skill).

## Check it worked

- Call it from the dashboard page and see the effect.
- For a `requireDashboardOrigin` route: a request without an `Origin` header, or with another one, gets 403. For
  example, `desk.test.mjs` checks that `POST /api/desk/start` without `Origin` gets 403.
- For a `requireDashboardRead` route: a request with `Sec-Fetch-Site: cross-site` gets 403.
- For a `requireHookToken` route: a request without the right `x-observer-token` gets 401 (only when the server has
  a token; a throwaway server started without `OBSERVER_TOKEN` accepts any).

## Related

- [privacy-and-security.md](../explanation/privacy-and-security.md)
