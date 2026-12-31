import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { RAW_DAYS } from '#shared/types'

type DB = Database.Database
let db: DB | null = null

const SCHEMA = `
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  runtime TEXT NOT NULL,
  session_id TEXT NOT NULL,
  agent_id TEXT,
  kind TEXT NOT NULL,
  tool_name TEXT,
  summary TEXT NOT NULL DEFAULT '',
  tone TEXT NOT NULL DEFAULT 'neutral',
  payload TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id, ts);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  root_path TEXT NOT NULL,
  name TEXT NOT NULL,
  display_name TEXT,
  created_at INTEGER NOT NULL,
  last_activity_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  runtime TEXT NOT NULL,
  project_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'unknown',
  model TEXT,
  permission_mode TEXT,
  status TEXT NOT NULL,
  status_since INTEGER NOT NULL,
  status_detail TEXT,
  last_prompt TEXT,
  last_message TEXT,
  title TEXT,
  transcript_path TEXT,
  started_at INTEGER NOT NULL,
  last_event_at INTEGER NOT NULL,
  ended_at INTEGER,
  end_reason TEXT,
  failure_reason TEXT,
  waiting_ms INTEGER NOT NULL DEFAULT 0,
  turns INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id);
CREATE INDEX IF NOT EXISTS idx_sessions_last ON sessions(last_event_at);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  parent_id TEXT,
  is_main INTEGER NOT NULL DEFAULT 0,
  type TEXT NOT NULL,
  description TEXT,
  spawn_tool_use_id TEXT,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  final_message TEXT,
  transcript_path TEXT
);
CREATE INDEX IF NOT EXISTS idx_agents_session ON agents(session_id);

CREATE TABLE IF NOT EXISTS tool_calls (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  input_summary TEXT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  duration_ms INTEGER,
  ok INTEGER,
  error TEXT,
  linked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tools_session ON tool_calls(session_id, started_at);
CREATE INDEX IF NOT EXISTS idx_tools_open ON tool_calls(session_id, ended_at);

CREATE TABLE IF NOT EXISTS tasks (
  session_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  title TEXT NOT NULL,
  active_form TEXT,
  status TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (session_id, task_id)
);

CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  agent_id TEXT,
  tool_name TEXT,
  input_summary TEXT,
  requested_at INTEGER NOT NULL,
  resolved_at INTEGER,
  outcome TEXT,
  request_id TEXT,
  remote_until INTEGER,
  decision TEXT,
  decision_data TEXT,
  input_json TEXT,
  tool_use_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_approvals_open ON approvals(resolved_at);

CREATE TABLE IF NOT EXISTS usage (
  message_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  model TEXT,
  input INTEGER NOT NULL DEFAULT 0,
  output INTEGER NOT NULL DEFAULT 0,
  cache_read INTEGER NOT NULL DEFAULT 0,
  cache_write INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_usage_session ON usage(session_id);
CREATE INDEX IF NOT EXISTS idx_usage_ts ON usage(ts);

CREATE TABLE IF NOT EXISTS transcript_offsets (
  path TEXT PRIMARY KEY,
  offset INTEGER NOT NULL DEFAULT 0,
  read_at INTEGER
);

CREATE TABLE IF NOT EXISTS files_changed (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  agent_id TEXT,
  path TEXT NOT NULL,
  tool TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_session ON files_changed(session_id);

-- The main conversation, for the session panel's chat view: your prompts (IDE or Crewdeck) and
-- Claude's final reply per turn. Masked; deleted by retention.
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  role TEXT NOT NULL,
  via TEXT,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, ts);

CREATE TABLE IF NOT EXISTS bg_tasks (
  session_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  expires_at INTEGER,
  ended_at INTEGER,
  PRIMARY KEY (session_id, task_id)
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

export function dataDir() {
  return resolve(process.env.OBSERVER_DATA_DIR || './data')
}

/** The hook payloads have a table of their own: emptying a column gives no space back, deleting rows does. Before 2026-12-26 they
 *  were in `events.payload`, which stays (always null) so that an older Crewdeck can still open this file. */
function splitRawEvents(db: DB) {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'event_raw'").get()) return
  const moved = db.transaction(() => {
    db.exec('CREATE TABLE event_raw (event_id INTEGER PRIMARY KEY, payload TEXT NOT NULL)')
    db.prepare('INSERT INTO event_raw SELECT id, payload FROM events WHERE payload IS NOT NULL AND ts >= ?').run(Date.now() - RAW_DAYS * 86_400_000)
    return db.prepare('UPDATE events SET payload = NULL WHERE payload IS NOT NULL').run().changes
  })()
  if (!moved) return
  try {
    db.exec('VACUUM') // once: a few seconds for some hundred MB
    db.pragma('wal_checkpoint(TRUNCATE)')
  } catch (err) {
    console.error('[observer] the database was not made smaller', (err as Error).message) // e.g. disk full: it still works
  }
}

/** Ids follow the order of arrival, so everything before the first event to keep can go. */
export function trimRawEvents(days: number) {
  useDb().prepare('DELETE FROM event_raw WHERE event_id < COALESCE((SELECT MIN(id) FROM events WHERE ts >= ?), 9e18)').run(Date.now() - days * 86_400_000)
}

export function useDb(): DB {
  if (db) return db
  const dir = dataDir()
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  db = new Database(join(dir, 'observer.db'))
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('foreign_keys = OFF')
  db.pragma('journal_size_limit = 16777216') // the write log goes back to 16 MB after a big write
  db.exec(SCHEMA)
  splitRawEvents(db)
  // Columns added after the first release: CREATE IF NOT EXISTS does not add them to old tables.
  const cols = new Set((db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map(c => c.name))
  if (!cols.has('title')) db.exec('ALTER TABLE sessions ADD COLUMN title TEXT')
  // 1 when the title was chosen (/rename, or Rename in Crewdeck): Claude Code's later AI titles don't replace it.
  // The session's own folder: usually the project's root, but Claude Desktop's scratch folders share one project.
  if (!cols.has('cwd')) db.exec('ALTER TABLE sessions ADD COLUMN cwd TEXT')
  // 1 while a New Chat has Remote Control on: a resumed chat turns it on again.
  if (!cols.has('desk_remote')) db.exec('ALTER TABLE sessions ADD COLUMN desk_remote INTEGER NOT NULL DEFAULT 0')
  // The model and effort a New Chat runs at, for when it is resumed (null: not known yet).
  if (!cols.has('desk_model')) db.exec('ALTER TABLE sessions ADD COLUMN desk_model TEXT')
  if (!cols.has('desk_effort')) db.exec('ALTER TABLE sessions ADD COLUMN desk_effort TEXT')
  // 1 while a New Chat has Ultracode on: Claude Code forgets it with the process, so a resumed chat is told again.
  if (!cols.has('desk_ultracode')) db.exec('ALTER TABLE sessions ADD COLUMN desk_ultracode INTEGER NOT NULL DEFAULT 0')
  if (!cols.has('title_custom')) db.exec('ALTER TABLE sessions ADD COLUMN title_custom INTEGER NOT NULL DEFAULT 0')
  // Reply from the browser: the waiting Stop hook's id, until when it waits, and a reply not yet picked up.
  for (const [c, t] of [['reply_waiter', 'TEXT'], ['reply_until', 'INTEGER'], ['reply_text', 'TEXT'], ['reply_files', 'TEXT'],
    // Stop from the dashboard: whether the last tool call's hook waits for an answer (0 no, 1 yes, 2 yes and it can
    // also hand over a Pause instruction), and when Stop was pressed.
    ['stop_gate', 'INTEGER'], ['stop_requested', 'INTEGER']]) {
    if (!cols.has(c!)) db.exec(`ALTER TABLE sessions ADD COLUMN ${c} ${t}`)
  }
  // Pause from the dashboard: when it was pressed, and when each agent was handed the instruction.
  if (!cols.has('pause_requested')) db.exec('ALTER TABLE sessions ADD COLUMN pause_requested INTEGER')
  const gCols = new Set((db.prepare('PRAGMA table_info(agents)').all() as { name: string }[]).map(c => c.name))
  if (!gCols.has('pause_told')) db.exec('ALTER TABLE agents ADD COLUMN pause_told INTEGER')
  const aCols = new Set((db.prepare('PRAGMA table_info(approvals)').all() as { name: string }[]).map(c => c.name))
  for (const [c, t] of [['request_id', 'TEXT'], ['remote_until', 'INTEGER'], ['decision', 'TEXT'], ['decision_data', 'TEXT'], ['input_json', 'TEXT'], ['tool_use_id', 'TEXT']]) {
    if (!aCols.has(c!)) db.exec(`ALTER TABLE approvals ADD COLUMN ${c} ${t}`)
  }
  // Projects → remove from the list: hidden until the folder is used again (sessions and history are kept).
  const pCols = new Set((db.prepare('PRAGMA table_info(projects)').all() as { name: string }[]).map(c => c.name))
  if (!pCols.has('hidden_at')) db.exec('ALTER TABLE projects ADD COLUMN hidden_at INTEGER')
  // Colour of the project's name badge on the board ('#rrggbb'), chosen on Projects. Null: the palette file's, else none.
  if (!pCols.has('color')) db.exec('ALTER TABLE projects ADD COLUMN color TEXT')
  // Reasoning effort of the turn (transcript lines carry it next to the model).
  const uCols = new Set((db.prepare('PRAGMA table_info(usage)').all() as { name: string }[]).map(c => c.name))
  if (!uCols.has('effort')) db.exec('ALTER TABLE usage ADD COLUMN effort TEXT')
  // Part of cache_write that went to the 1-hour cache (priced 2x input instead of 1.25x). Rows read before this column: 0.
  if (!uCols.has('cache_write_1h')) db.exec('ALTER TABLE usage ADD COLUMN cache_write_1h INTEGER NOT NULL DEFAULT 0')
  // Attachments of a conversation message (JSON Attachment[]).
  const mCols = new Set((db.prepare('PRAGMA table_info(messages)').all() as { name: string }[]).map(c => c.name))
  if (!mCols.has('attachments')) db.exec('ALTER TABLE messages ADD COLUMN attachments TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS idx_approvals_request ON approvals(request_id)')
  // Runs a New Chat started itself, recorded as New Chats before 0.3.7: their first event is a hook's, not Crewdeck's own.
  db.exec(`UPDATE sessions SET source = 'Nested' WHERE source = 'Desk' AND desk_model IS NULL AND
    (SELECT r.payload FROM events e JOIN event_raw r ON r.event_id = e.id WHERE e.session_id = sessions.id ORDER BY e.id LIMIT 1)
      LIKE '%"hook_event_name":"SessionStart"%"source":"startup"%'`)
  // Repair subagents whose final recorded event was turn.failed (e.g. rate_limit) before subagent turn.failed tracking.
  db.exec(`
    UPDATE agents
    SET status = 'failed',
        ended_at = COALESCE(ended_at, (
          SELECT MAX(e.ts) FROM events e
          WHERE e.session_id = agents.session_id AND e.agent_id = agents.id AND e.kind = 'turn.failed'
        ))
    WHERE is_main = 0
      AND status IN ('working', 'needs_approval', 'stopped')
      AND EXISTS (
        SELECT 1 FROM events e
        WHERE e.session_id = agents.session_id
          AND e.agent_id = agents.id
          AND e.kind = 'turn.failed'
          AND NOT EXISTS (
            SELECT 1 FROM events e2
            WHERE e2.session_id = agents.session_id
              AND e2.agent_id = agents.id
              AND e2.ts > e.ts
              AND e2.kind IN ('agent.finished', 'tool.started')
          )
      )
  `)
  return db
}
