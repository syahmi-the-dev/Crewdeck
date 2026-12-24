# How to add a control request to the Desk driver

Use this when a New Chat (a Desk chat) needs something only Claude Code's own control channel offers, the way `/btw`,
the context gauge and the model switch were added. A Desk chat is a `claude -p` process that
[desk.ts](../../server/utils/desk.ts) drives over stdin and stdout with JSON lines. A **control request** is one of
those lines: `{"type":"control_request","request_id":…,"request":{"subtype":…}}`. Claude Code answers with a
`control_response` line carrying the same `request_id`.

The subtypes in use today: `initialize`, `get_settings`, `get_context_usage`, `side_question`, `interrupt`,
`set_model`, `set_permission_mode`, `apply_flag_settings`, `mcp_status`, `mcp_toggle`, `mcp_reconnect`.

If the route only needs the answer back (no state to keep), skip steps 2 to 6: `await ask(d, { subtype: … })` in
desk.ts sends the request and resolves with Claude's `response` (502 on an error answer, 504 after a timeout), as
`deskMcp()` does. To ask Claude Code something with no chat running, use `probeClaude()` (see `probeCommands()`).

1. Prove that your Claude Code version answers the subtype before you build on it. Send it from a short test (see
   step 8) and log the whole answer. Write down the fields you rely on and the Claude Code version.
2. In `desk.ts`, add a name for it to the `Control` type, for example `'files'`.
3. Write the function that sends it. Remember the request, so its answer can be matched:

   ```ts
   const id = randomUUID()
   d.controls.set(id, { what: 'files' })             // value: optional, e.g. what was asked for
   write(d, { type: 'control_request', request_id: id, request: { subtype: '<subtype>', /* fields */ } })
   ```

   For an action the user starts, get the chat with `alive(sessionId)`: it throws 409 when the chat is not running.
   For a request the driver sends by itself, return early when `d.exited || d.closing` (see `askContext()`).
4. Handle the answer in `onLine()`, in the `control_response` branch. Add `else if (c.what === 'files')` before the
   generic error line. `r.subtype === 'success'` means `r.response` holds the answer; otherwise read `r.error` and
   `r.error_code` (as the `btw` branch does for `side_question_cancelled`). Pass any text from Claude through
   `maskTrim()` before you keep it.
5. Keep the result on the chat's `Driven` record (memory only), or in the database if it must survive a restart (see
   [add-a-database-column.md](add-a-database-column.md)).
6. To show it, add the field to `DeskView` and `deskView()` in `desk.ts`, and to `SessionView.desk` in
   [shared/types.ts](../../shared/types.ts). The branch ends with `publishSession(d.id)`, so open pages get it at once.
   Show it in the Desk part of [SessionInspector.vue](../../app/components/SessionInspector.vue).
7. If the dashboard starts it, add a route under `server/api/desk/[id]/` with `requireDashboardOrigin` that calls
   your function, as `btw.post.ts` calls `askBtw()`. See [add-an-api-endpoint.md](add-an-api-endpoint.md).
8. Add a step to [scripts/desk.test.mjs](../../scripts/desk.test.mjs): call the route, then `wait()` until
   `/api/sessions/<id>` shows the result, and assert on it.

## Check it worked

Run `node scripts/desk.test.mjs` (real Claude Code, a few cents; see
[test-a-change.md](test-a-change.md#test-new-chat-desk-chats-end-to-end)). It must end with `desk test: OK`. Then start
a New Chat on a throwaway server and use the feature from the session panel.

## Related

- [Implementation notes §4c](../reference/implementation-notes.md#4c-new-chat-desk-chats) lists what the driver does and which control request each feature uses.
- [ADR 0015](../explanation/decisions/0015-new-chat-drives-headless-claude-code.md): why New Chat drives headless Claude Code
- [http-api.md](../reference/http-api.md) · [remote-control.md](../explanation/remote-control.md)
