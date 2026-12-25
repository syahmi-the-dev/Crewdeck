// Import history from the old Docker version of Crewdeck, then called The Observer (its observer.db), into this one, for History and
// Analytics. Only adds: sessions the new database doesn't have yet, with their projects, agents, tool calls, token
// usage, approvals, messages, changed files and events. Nothing that is already here is changed or removed.
//
//   docker cp the-observer:/data/. <folder>                       # copy the old database out of its container
//   node scripts/importOld.mjs <folder>/observer.db               # dry run: counts only
//   node scripts/importOld.mjs <folder>/observer.db --apply       # backup next to the database, then import
//
// Target: OBSERVER_DATA_DIR/observer.db, else %LOCALAPPDATA%/the-observer/data/observer.db (what start.cmd uses).
// Safe while Crewdeck runs (one short transaction). Skipped: sessions present in both, the removed Antigravity
// runtime's sessions. Imported sessions that were still open in the old app are closed (Ended, reason "imported"), so
// they don't come back to the live board. The imported ids are kept in the settings row `imported_old` (undo by hand).
import Database from 'better-sqlite3'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const args = process.argv.slice(2)
const oldPath = args.find(a => !a.startsWith('--'))
const apply = args.includes('--apply')
if (!oldPath || !existsSync(oldPath)) {
  console.error('Usage: node scripts/importOld.mjs <old observer.db> [--apply]')
  process.exit(2)
}
const local = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
// start.cmd's folder ("the-observer-desk" before 2026-12-20, moved at the next start).
const dataDir = process.env.OBSERVER_DATA_DIR || [join(local, 'the-observer', 'data'), join(local, 'the-observer-desk', 'data')].find(d => existsSync(d)) || join(local, 'the-observer', 'data')
const target = join(dataDir, 'observer.db')
if (!existsSync(target)) {
  console.error(`No database at ${target} (start Crewdeck once, or set OBSERVER_DATA_DIR)`)
  process.exit(2)
}

const old = new Database(oldPath, { readonly: true, fileMustExist: true })
const db = new Database(target, { fileMustExist: true })
db.pragma('busy_timeout = 10000')

const have = new Set(db.prepare('SELECT id FROM sessions').all().map(r => r.id))
const sessions = old.prepare("SELECT * FROM sessions WHERE runtime = 'claude-code'").all().filter(s => !have.has(s.id))
const ids = sessions.map(s => s.id)
const skipped = old.prepare('SELECT COUNT(*) n FROM sessions').get().n - sessions.length
const inIds = (table, col = 'session_id') => {
  if (!ids.length) return []
  const rows = []
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500)
    rows.push(...old.prepare(`SELECT * FROM ${table} WHERE ${col} IN (${part.map(() => '?').join(',')})`).all(...part))
  }
  return rows
}
const projectIds = [...new Set(sessions.map(s => s.project_id))]
const projects = old.prepare('SELECT * FROM projects').all().filter(p => projectIds.includes(p.id))
const data = {
  sessions,
  projects,
  agents: inIds('agents'),
  tool_calls: inIds('tool_calls'),
  usage: inIds('usage'),
  approvals: inIds('approvals'),
  messages: inIds('messages'),
  files_changed: inIds('files_changed'),
  events: inIds('events')
}
// The Docker app read transcripts at /claude-projects/…; here they are read at their host paths.
const claudeProjects = join(process.env.HOST_CLAUDE_DIR || join(homedir(), '.claude'), 'projects').replace(/\\/g, '/')
const paths = new Set(sessions.map(s => s.transcript_path?.replace(/\\/g, '/')).filter(Boolean))
data.transcript_offsets = old.prepare('SELECT * FROM transcript_offsets').all()
  .map(o => ({ ...o, path: o.path.replace(/^\/claude-projects/, claudeProjects) }))
  .filter(o => paths.has(o.path) || [...paths].some(p => o.path.startsWith(p.replace(/\.jsonl$/, '/'))))

const cols = t => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name)
console.log(`From ${oldPath}`)
console.log(`Into ${target}`)
console.log(`Sessions to import: ${sessions.length} (skipped ${skipped}: already here or Antigravity)`)
for (const [t, rows] of Object.entries(data)) if (t !== 'sessions') console.log(`  ${t.padEnd(18)} ${rows.length}`)
if (!apply) {
  console.log('\nDry run. Add --apply to import.')
  process.exit(0)
}

const backup = target.replace(/\.db$/, `.before-import-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.db`)
await db.backup(backup)
console.log(`\nBackup: ${backup}`)

const OPEN = new Set(['thinking', 'running_tool', 'waiting_subagent', 'needs_approval', 'your_turn', 'unresponsive', 'failed', 'idle'])
// Integer ids are new here (they would collide); text ids are kept.
const DROP_ID = new Set(['approvals', 'messages', 'files_changed', 'events'])
const counts = {}
db.transaction(() => {
  for (const [t, rows] of Object.entries(data)) {
    const target = cols(t).filter(c => !(DROP_ID.has(t) && c === 'id'))
    let n = 0
    for (const r0 of rows) {
      const r = { ...r0 }
      if (t === 'sessions' && OPEN.has(r.status)) {
        r.status = 'ended'
        r.status_since = r.last_event_at
        r.ended_at = r.ended_at ?? r.last_event_at
        r.end_reason = r.end_reason ?? 'imported'
      }
      if (t === 'agents' && (r.status === 'working' || r.status === 'needs_approval')) { r.status = 'stopped'; r.ended_at = r.ended_at ?? r.started_at }
      if (t === 'tool_calls' && r.ended_at == null) r.ended_at = r.started_at
      if (t === 'approvals' && r.resolved_at == null) { r.resolved_at = r.requested_at; r.remote_until = null }
      if (t === 'events') r.payload = null // older than Crewdeck keeps it (server/utils/db.ts)
      const use = target.filter(c => c in r)
      n += db.prepare(`INSERT OR IGNORE INTO ${t} (${use.join(',')}) VALUES (${use.map(() => '?').join(',')})`).run(...use.map(c => r[c])).changes
    }
    counts[t] = n
  }
  // A project that already exists here: keep it, but let it start when its first imported session did.
  for (const p of projects) db.prepare('UPDATE projects SET created_at = MIN(created_at, ?) WHERE id = ?').run(p.created_at, p.id)
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('imported_old', ?)").run(JSON.stringify({ at: Date.now(), from: oldPath, sessions: ids }))
})()
console.log('Imported:', JSON.stringify(counts))
