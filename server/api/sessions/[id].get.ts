// Full detail for the agent inspector.
import type { Attachment, ChatEntry } from '#shared/types'
import { adapterFor } from '../../adapters'

export default defineEventHandler((event) => {
  // The chat carries commands and their output: only Crewdeck's page on localhost (blocks DNS rebinding).
  requireDashboardRead(event)
  const id = getRouterParam(event, 'id')!
  const db = useDb()
  const session = buildSessionView(id)
  if (!session) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  const tools = db.prepare('SELECT id, agent_id, tool_name, input_summary, started_at, ended_at, duration_ms, ok, error FROM tool_calls WHERE session_id = ? ORDER BY started_at DESC LIMIT 500').all(id)
  const tasks = db.prepare('SELECT task_id AS id, title, active_form AS activeForm, status FROM tasks WHERE session_id = ? ORDER BY position').all(id)
  const files = db.prepare(`SELECT path, tool, agent_id, MAX(ts) AS ts, COUNT(*) AS edits FROM files_changed WHERE session_id = ? GROUP BY path ORDER BY ts DESC LIMIT 300`).all(id)
  const approvals = db.prepare('SELECT * FROM approvals WHERE session_id = ? ORDER BY requested_at DESC LIMIT 100').all(id)
  const timeline = (db.prepare('SELECT id, ts, agent_id, kind, tool_name, summary, tone, payload FROM events WHERE session_id = ? ORDER BY ts DESC, id DESC LIMIT 1500').all(id) as any[])
    .map(e => ({ ...e, payload: e.payload ? safeParse(e.payload) : null }))
  const usageByModel = db.prepare('SELECT model, SUM(input) AS input, SUM(output) AS output, SUM(cache_read) AS cacheRead, SUM(cache_write) AS cacheWrite FROM usage WHERE session_id = ? GROUP BY model').all(id)
  // The last 30 lines of the conversation, oldest first.
  const messages = (db.prepare('SELECT id, ts, role, via, text, attachments FROM messages WHERE session_id = ? ORDER BY ts DESC, id DESC LIMIT 30').all(id) as any[])
    .reverse().map(m => ({ ...m, attachments: m.attachments ? JSON.parse(m.attachments) : [] }))
  return { session, tools, tasks, files, approvals, timeline, usageByModel, messages, chat: buildChat(id, messages) }
})

// The conversation like Claude Code shows it: your messages (hooks) between Claude's thinking, text and tool calls
// (transcript). Without a readable transcript, Claude's replies stored at each Stop stand in.
// Messages stored before sent files were recognised still carry the path list in their text.
function withSentFiles(text: string, attachments: Attachment[]) {
  if (attachments?.length) return { text, attachments }
  return splitSentFiles(text)
}

function buildChat(id: string, messages: any[]): ChatEntry[] {
  const s = useDb().prepare('SELECT runtime, transcript_path FROM sessions WHERE id = ?').get(id) as { runtime: string, transcript_path: string | null } | undefined
  const showDiffs = getSettings().showDiffs
  // The reader's items are cached: copy instead of changing them.
  const items = (s ? adapterFor(s.runtime).readChat?.(s.transcript_path) ?? [] : [])
    .map(i => (i.kind === 'tool' && i.diff && !showDiffs ? { ...i, diff: null } : i))
  const users: ChatEntry[] = messages.filter(m => m.role === 'user' || !items.length).map(m => m.role === 'user'
    ? { kind: 'user', key: `m${m.id}`, ts: m.ts, via: m.via, ...withSentFiles(m.text, m.attachments) }
    : { kind: 'assistant', key: `m${m.id}`, ts: m.ts, text: m.text })
  // Only what falls inside the stored window of messages, so the two sides line up.
  const from = messages.length >= 30 ? messages[0].ts : 0
  // A command typed in Claude Code may also have reached the prompt hook: keep one copy.
  const dup = (i: ChatEntry) => i.kind === 'user' && users.some(u => u.kind === 'user' && u.text === i.text && Math.abs(u.ts - i.ts) < 10_000)
  return [...users, ...items.filter(i => i.ts >= from && !dup(i)).slice(-400)].sort((a, b) => a.ts - b.ts)
}

function safeParse(s: string) {
  try {
    return JSON.parse(s)
  } catch {
    return s
  }
}
