# 0040. The raw hook data has its own table and is kept for 3 days

- **Status:** Accepted
- **Date:** 2026-12-26
- **Sources:** owner's request, conversation of 2026-12-26; `server/utils/db.ts` (`splitRawEvents`, `trimRawEvents`),
  `server/api/events/[id].get.ts`, `server/plugins/observer.ts`; `scripts/reducer.test.mjs`

## Context

After 18 days the owner's database was 245 MB, of which about 130 MB was `events.payload`: the masked hook data that only
the session panel's Raw events tab shows. The panel also loaded it with every refresh, about 2 MB for a busy session, up
to once a second while Claude works.

## Options considered

1. **Set old payloads to null.** Tried on a copy: 58,689 payloads emptied, and the file had 1.4 MB free. SQLite keeps the
   half-empty pages, so new events would go on making the file grow.
2. **Set to null and compact the file regularly.** Compacting stops the server for about 3 seconds each time.
3. **A table of its own.** Deleting rows frees whole pages, which the next events use again.
4. **Don't store it.** It is the first thing to look at when a hook event is read wrongly.

## Decision

Option 3: `event_raw`, kept 3 days (`RAW_DAYS`). The page asks for the data of one event when it is opened.

- The first start moves the last 3 days over, empties the old column and compacts the file once. On a copy of the
  owner's database: 5 s until the server answered, 245 MB to 151 MB, half of it from the last 3 busy days.
- The column `events.payload` stays, always null, so that an older Crewdeck can still open the file.

## Consequences

- Raw events older than 3 days show no hook data; their line in the timeline stays.
- The list in Raw events names our own kind of event (`tool.started`); the hook's name is in the data.
- The one-time compacting needs free disk space of about the size of the database. Without it the start goes on and the
  file only stays large.
