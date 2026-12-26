// Background work that starts with the server: spool reader, status timers,
// token-usage sweep and retention cleanup.
import { existsSync, readFileSync, renameSync, unlinkSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { RAW_DAYS } from '#shared/types'

function spoolDir() {
  return process.env.OBSERVER_SPOOL_DIR || join(homedir(), '.the-observer')
}

function drainSpool() {
  const dir = spoolDir()
  if (!existsSync(dir)) return
  const pending = readdirSync(dir).filter(f => f === 'spool.jsonl' || /^spool\.processing\.\d+\.jsonl$/.test(f))
  for (const name of pending) {
    let file = join(dir, name)
    if (name === 'spool.jsonl') {
      const moved = join(dir, `spool.processing.${Date.now()}.jsonl`)
      try {
        renameSync(file, moved)
        file = moved
      } catch {
        continue
      }
    }
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean)
    const items: any[] = []
    for (const line of lines) {
      try {
        items.push(JSON.parse(line))
      } catch {}
    }
    items.sort((a, b) => (a?._observer?.ts ?? 0) - (b?._observer?.ts ?? 0))
    let n = 0
    for (const raw of items) if (ingestRaw(raw)) n++
    try {
      unlinkSync(file)
    } catch {}
    if (n) console.log(`[observer] applied ${n} spooled events`)
  }
}

function statusTimers() {
  const db = useDb()
  const s = getSettings()
  const now = Date.now()
  const changed: string[] = []
  const mark = (rows: any[], status: string, detail: string | null) => {
    for (const r of rows) {
      db.prepare('UPDATE sessions SET status = ?, status_since = ?, status_detail = ?, waiting_ms = waiting_ms + ? WHERE id = ?')
        .run(status, now, detail, r.add_ms ?? 0, r.id)
      changed.push(r.id)
    }
  }
  const quiet = now - s.unresponsiveMinutes * 60_000
  const toolCap = now - 2 * 3600_000
  // Subagent silent with no tool open and its spawning call returned (a missed SubagentStop) → stopped.
  // A tool call open for over 2 hours no longer counts: the agent died without reporting (network loss, killed host).
  const lost = db.prepare(`SELECT id, session_id FROM agents a WHERE is_main = 0 AND status IN ('working','needs_approval') AND started_at < ?
      AND NOT EXISTS (SELECT 1 FROM tool_calls t WHERE t.session_id = a.session_id AND t.ended_at IS NULL AND t.started_at >= ?
        AND (t.agent_id = a.id OR (t.agent_id = a.session_id AND t.tool_name IN ('Agent','Task'))))
      AND NOT EXISTS (SELECT 1 FROM events e WHERE e.session_id = a.session_id AND e.ts >= ? AND e.agent_id = a.id)`).all(quiet, toolCap, quiet) as any[]
  for (const a of lost) {
    db.prepare("UPDATE agents SET status = 'stopped', ended_at = ? WHERE id = ?").run(now, a.id)
    if (!changed.includes(a.session_id)) changed.push(a.session_id)
  }
  // A finished subagent runs nothing: a call it left open (no PostToolUse) would keep its session "working" for ever.
  db.prepare(`UPDATE tool_calls SET ended_at = ? WHERE ended_at IS NULL
      AND agent_id IN (SELECT id FROM agents WHERE is_main = 0 AND status IN ('completed','failed','stopped'))`).run(now)
  // Turn over, only background subagents were running, and they went silent (a missed SubagentStop):
  // the user is the one who can act, so Your turn rather than Unresponsive.
  mark(db.prepare(`SELECT id FROM sessions s WHERE status = 'waiting_subagent' AND last_event_at < ?
      AND NOT EXISTS (SELECT 1 FROM tool_calls t WHERE t.session_id = s.id AND t.agent_id = s.id AND t.ended_at IS NULL)`).all(quiet),
  'your_turn', 'Background subagents went quiet')
  // Working but silent, with no tool running (or a tool open for over 2 hours).
  // Thinking = the main agent is in a model call: only its own open tool excuses the silence, not a subagent's.
  mark(db.prepare(`SELECT id FROM sessions s WHERE status IN ('thinking','waiting_subagent') AND last_event_at < ?
      AND NOT EXISTS (SELECT 1 FROM tool_calls t WHERE t.session_id = s.id AND t.ended_at IS NULL AND t.tool_name NOT IN ('Agent','Task')
        AND (s.status = 'waiting_subagent' OR t.agent_id = s.id))`).all(quiet),
  'unresponsive', `No activity for ${s.unresponsiveMinutes} min`)
  mark(db.prepare("SELECT id FROM sessions WHERE status IN ('thinking','running_tool','waiting_subagent') AND last_event_at < ?").all(toolCap), 'unresponsive', 'Tool running for over 2 hours')
  // Your turn for too long → idle (waiting time capped at the idle threshold).
  // Your turn → Idle, except while the session has a background task running (it wakes when that ends; 6 h at most).
  mark(db.prepare(`SELECT id, ? AS add_ms FROM sessions WHERE status = 'your_turn' AND status_since < ? AND NOT EXISTS (SELECT 1 FROM bg_tasks b
      WHERE b.session_id = sessions.id AND b.ended_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > ?) AND b.started_at > ?)`)
    .all(s.idleMinutes * 60_000, now - s.idleMinutes * 60_000, now, now - 6 * 3600_000), 'idle', null)
  // Long-stale attention states → idle.
  mark(db.prepare("SELECT id FROM sessions WHERE status IN ('unresponsive','failed') AND last_event_at < ?").all(now - 12 * 3600_000), 'idle', 'Stale')
  for (const id of changed) publishSession(id)
}

function usageSweep() {
  const db = useDb()
  const ids = db.prepare(`SELECT id FROM sessions WHERE status IN ('thinking','running_tool','waiting_subagent','needs_approval') OR (last_event_at > ?)`)
    .all(Date.now() - 5 * 60_000) as any[]
  for (const r of ids) refreshUsage(r.id)
}

function retention() {
  const db = useDb()
  const days = getSettings().retentionDays
  const cutoff = Date.now() - days * 86_400_000
  db.prepare('DELETE FROM events WHERE ts < ?').run(cutoff)
  trimRawEvents(Math.min(days, RAW_DAYS))
  db.prepare('DELETE FROM tool_calls WHERE started_at < ?').run(cutoff)
  db.prepare('DELETE FROM bg_tasks WHERE started_at < ?').run(cutoff)
  db.prepare('DELETE FROM approvals WHERE requested_at < ?').run(cutoff)
  db.prepare('DELETE FROM messages WHERE ts < ?').run(cutoff)
  // Files sent with dashboard replies: one folder each, gone with the messages that showed them.
  const replies = repliesDir()
  if (existsSync(replies)) {
    for (const f of readdirSync(replies)) {
      const p = join(replies, f)
      if (statSync(p).mtimeMs < cutoff) rmSync(p, { recursive: true, force: true })
    }
  }
  // An older reducer bug created an empty "Unknown project" row on every event.
  db.prepare("DELETE FROM projects WHERE id = 'unknown' AND NOT EXISTS (SELECT 1 FROM sessions WHERE project_id = 'unknown')").run()
}

export default defineNitroPlugin((nitroApp) => {
  // Build-time prerender has no runtime to keep alive.
  if (import.meta.prerender) return
  useDb()
  groupScratchProjects()
  assignProjectColors() // projects with no colour (none chosen, none in the palette file) get a distinct one
  // Claude Code chats started by New Chat end with the server.
  nitroApp.hooks.hook('close', shutdownDesk)
  restoreDesks() // picks up New Chats still running on the chat host, then settles the rest
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { shutdownDesk(); process.exit(0) })
  const safe = (fn: () => void, name: string) => () => {
    try {
      fn()
    } catch (err) {
      console.error(`[observer] ${name} failed`, (err as Error).message)
    }
  }
  setTimeout(safe(drainSpool, 'spool'), 1000)
  setInterval(safe(drainSpool, 'spool'), 60_000)
  setInterval(safe(statusTimers, 'timers'), 15_000)
  setInterval(safe(() => remindWaiting(), 'reminders'), 15_000)
  setInterval(safe(usageSweep, 'usage sweep'), 30_000)
  setTimeout(safe(retention, 'retention'), 5_000)
  setInterval(safe(retention, 'retention'), 6 * 3600_000)
  setTimeout(safe(autoBackup, 'backup'), 30_000)
  setInterval(safe(autoBackup, 'backup'), 5 * 60_000)
  safe(noteVersion, 'version')()
  setTimeout(safe(autoCheckUpdate, 'update check'), 10_000)
  setInterval(safe(autoCheckUpdate, 'update check'), 3600_000) // asks once a day; hourly, so a PC that slept catches up
  setInterval(safe(autoInstallUpdate, 'automatic update'), 60_000) // only with Settings → Install updates automatically
  console.log(`[observer] ready · data in ${dataDir()}`)
})
