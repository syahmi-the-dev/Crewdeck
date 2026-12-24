# How to add a database column

Use this when the reducer or a view needs to store something new. There are no migration files: the schema is
upgraded in place at start-up by `useDb()` in [db.ts](../../server/utils/db.ts). It runs `SCHEMA` (the
`CREATE TABLE IF NOT EXISTS` statements) first, then adds missing columns. So one check after `SCHEMA` covers both new
and existing databases.

1. In `useDb()`, after `db.exec(SCHEMA)`, add a check for the table. Read its columns with `PRAGMA table_info`, then
   add the column if it is missing. For example, `projects.hidden_at` (Projects → Remove from the list):

   ```ts
   // Projects → remove from the list: hidden until the folder is used again (sessions and history are kept).
   const pCols = new Set((db.prepare('PRAGMA table_info(projects)').all() as { name: string }[]).map(c => c.name))
   if (!pCols.has('hidden_at')) db.exec('ALTER TABLE projects ADD COLUMN hidden_at INTEGER')
   ```

   If the table already has a check (`cols` for `sessions`, `gCols` agents, `aCols` approvals, `pCols` projects,
   `uCols` usage, `mCols` messages), reuse its set. Several columns can share one loop, as the `sessions` reply
   columns do.
2. Write one comment line on what the column holds and why.
3. A `NOT NULL` column needs a `DEFAULT` (SQLite cannot add it otherwise), for example
   `cache_write_1h INTEGER NOT NULL DEFAULT 0`.
4. An index on the new column goes after the `ALTER TABLE`, not in `SCHEMA`: on an existing database `SCHEMA` runs
   before the column exists. See `idx_approvals_request`.
5. Decide what old rows mean: they get `NULL` or the default. Make the code handle that. For example, `hidden_at IS
   NULL` means "shown", and usage rows read before `effort` existed show the model only.
6. If it holds text from agents, mask it with [mask.ts](../../server/utils/mask.ts). If it should expire, add it to
   retention in [observer.ts](../../server/plugins/observer.ts).
7. Update [database.md](../reference/database.md).

## Check it worked

Start a throwaway server (see [test-a-change.md](test-a-change.md)) once with `OBSERVER_DATA_DIR` pointing at a copy
of an existing `observer.db`, and once at an empty folder. Both must start without errors, and `replay.mjs --check`
must pass. Never test against the live data folder.
