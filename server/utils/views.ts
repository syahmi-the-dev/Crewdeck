// Builds the JSON views the pages consume.
import type { ActivityEvent, AgentView, ContextUsage, OpenApproval, SessionView, TokenTotals } from '#shared/types'
import { NESTED, WORKING_STATUSES } from '#shared/types'
import { useDb } from './db'
import { maskTrim } from './mask'
import { paletteColor } from './palette'
import { getSettings } from './settings'

type Row = Record<string, any>

/** Reply from the browser. reply_until set = this session's Stop hook has registered at least once (it has
 *  the --wake entry); reply_waiter = a hook waiting now; reply_text = a reply not yet picked up. */
export function replyMode(s: Row, now = Date.now()): 'now' | 'queue' | null {
  if (s.ended_at || !getSettings().replyFromBrowser) return null
  const working = WORKING_STATUSES.includes(s.status) || s.status === 'needs_approval'
  if (s.reply_waiter && s.reply_until > now && !working) return 'now'
  // Mid-turn: the next Stop hook picks the reply up as soon as the turn ends.
  if (s.reply_until && working) return 'queue'
  return null
}

function replyView(s: Row) {
  const mode = replyMode(s)
  const queued = s.reply_text ? maskTrim(s.reply_text, 2000) : null
  if (!mode && !queued) return null
  return { mode, until: mode === 'now' ? s.reply_until : null, queued, files: s.reply_files ? JSON.parse(s.reply_files) : [] }
}

const emptyTokens = (): TokenTotals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, asOf: null })

export function eventView(r: Row): ActivityEvent {
  return {
    id: r.id,
    ts: r.ts,
    sessionId: r.session_id,
    agentId: r.agent_id ?? null,
    projectId: r.project_id ?? null,
    projectName: r.project_name ?? null,
    kind: r.kind,
    toolName: r.tool_name ?? null,
    summary: r.summary,
    tone: r.tone
  }
}

export function approvalView(a: Row): OpenApproval {
  let input: Record<string, any> | null = null
  try {
    input = a.input_json ? JSON.parse(a.input_json) : null
  } catch {}
  const live = a.remote_until && a.remote_until > Date.now() && !a.resolved_at
  return { id: a.id, toolName: a.tool_name, summary: a.input_summary, input, until: live ? a.remote_until : null, quick: live ? quickHash(a.request_id, a.tool_name, a.input_summary) : null }
}

/** The main agent's context fill: Claude Code's own count for a running Desk chat, else the newest reply's input
 *  (fresh + cached tokens, plus what it wrote) against the window Claude Code last reported. */
function contextOf(sessionId: string): ContextUsage | null {
  const exact = deskContext(sessionId)
  if (exact) return exact
  const u = useDb().prepare(`SELECT input, cache_read, cache_write, output, ts FROM usage WHERE session_id = ? AND agent_id = ?
    ORDER BY ts DESC LIMIT 1`).get(sessionId, sessionId) as Row | undefined
  if (!u) return null
  const w = contextWindow()
  return { used: u.input + u.cache_read + u.cache_write + u.output, max: w.max, compactAt: w.compactAt, exact: false, asOf: u.ts }
}

// Still running: not ended, not past a Monitor's timeout, and started in the last day (a missed end can't linger).
const BG_SQL = 'session_id = ? AND ended_at IS NULL AND (expires_at IS NULL OR expires_at > ?) AND started_at > ?'
function runningBgTasks(db: ReturnType<typeof useDb>, sid: string): SessionView['backgroundTasks'] {
  const now = Date.now()
  return (db.prepare(`SELECT task_id, kind, label, started_at FROM bg_tasks WHERE ${BG_SQL} ORDER BY started_at DESC LIMIT 10`).all(sid, now, now - 86_400_000) as Row[])
    .map(r => ({ id: r.task_id, kind: r.kind, label: r.label, startedAt: r.started_at }))
}

export function buildSessionView(sessionId: string): SessionView | null {
  const db = useDb()
  const s = db.prepare(`SELECT s.*, p.root_path, COALESCE(p.display_name, p.name) AS project_name, p.name AS project_folder, p.color AS project_color
    FROM sessions s LEFT JOIN projects p ON p.id = s.project_id WHERE s.id = ?`).get(sessionId) as Row | undefined
  if (!s) return null

  const usage = new Map<string, TokenTotals>()
  // SQLite fills the bare model/effort columns from the row with MAX(ts): the newest turn.
  const latest = new Map<string, { model: string | null, effort: string | null }>()
  for (const u of db.prepare(`SELECT agent_id, SUM(input) AS input, SUM(output) AS output, SUM(cache_read) AS cr, SUM(cache_write) AS cw, MAX(ts) AS as_of, model, effort
      FROM usage WHERE session_id = ? GROUP BY agent_id`).all(sessionId) as Row[]) {
    usage.set(u.agent_id, { input: u.input ?? 0, output: u.output ?? 0, cacheRead: u.cr ?? 0, cacheWrite: u.cw ?? 0, asOf: u.as_of ?? null })
    latest.set(u.agent_id, { model: u.model ?? null, effort: u.effort ?? null })
  }
  const tools = new Map<string, { n: number, failed: number }>()
  for (const t of db.prepare('SELECT agent_id, COUNT(*) AS n, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failed FROM tool_calls WHERE session_id = ? GROUP BY agent_id').all(sessionId) as Row[]) {
    tools.set(t.agent_id, { n: t.n, failed: t.failed ?? 0 })
  }
  const open = db.prepare('SELECT agent_id, tool_name, started_at FROM tool_calls WHERE session_id = ? AND ended_at IS NULL ORDER BY started_at DESC').all(sessionId) as Row[]
  const openFor = (agentId: string) => open.find(o => o.agent_id === agentId && o.tool_name !== 'Agent' && o.tool_name !== 'Task')

  const agentRows = db.prepare('SELECT * FROM agents WHERE session_id = ? ORDER BY is_main DESC, started_at ASC').all(sessionId) as Row[]
  const mainRow = agentRows.find(a => a.is_main)
  const agents: AgentView[] = agentRows.map(a => ({
    id: a.id,
    sessionId,
    parentId: a.parent_id,
    isMain: !!a.is_main,
    type: a.is_main ? 'Session' : a.type,
    description: a.description,
    status: a.status,
    currentTool: openFor(a.id)?.tool_name ?? null,
    startedAt: a.started_at,
    endedAt: a.ended_at,
    finalMessage: a.final_message,
    tokens: usage.get(a.id) ?? emptyTokens(),
    toolCalls: tools.get(a.id)?.n ?? 0,
    model: latest.get(a.id)?.model ?? null,
    effort: latest.get(a.id)?.effort ?? null
  }))

  const total = emptyTokens()
  for (const t of usage.values()) {
    total.input += t.input
    total.output += t.output
    total.cacheRead += t.cacheRead
    total.cacheWrite += t.cacheWrite
    total.asOf = Math.max(total.asOf ?? 0, t.asOf ?? 0) || null
  }
  let toolCalls = 0
  let toolFailures = 0
  for (const t of tools.values()) {
    toolCalls += t.n
    toolFailures += t.failed
  }

  // One the browser can still answer first, else the oldest.
  const appr = db.prepare(`SELECT id, request_id, tool_name, input_summary, input_json, remote_until FROM approvals WHERE session_id = ? AND resolved_at IS NULL
    ORDER BY (remote_until > ?) DESC, requested_at ASC LIMIT 1`).get(sessionId, Date.now()) as Row | undefined

  const tasks = db.prepare('SELECT title, active_form, status FROM tasks WHERE session_id = ? ORDER BY position ASC').all(sessionId) as Row[]
  const active = tasks.find(t => t.status === 'in_progress')
  const done = tasks.filter(t => t.status === 'completed').length
  const mainOpen = openFor(sessionId)
  const currentTask = active
    ? (active.active_form || active.title)
    : s.last_prompt ? String(s.last_prompt).replace(/\s+/g, ' ').slice(0, 160) : null

  return {
    id: s.id,
    runtime: s.runtime,
    projectId: s.project_id,
    projectName: s.project_name ?? 'Unknown project',
    projectColor: s.project_color ?? paletteColor(s.project_folder),
    backgroundTasks: runningBgTasks(db, s.id),
    projectPath: s.root_path ?? '',
    cwd: s.cwd ?? s.root_path ?? '',
    source: s.source,
    model: s.model,
    permissionMode: s.permission_mode,
    status: s.status,
    statusSince: s.status_since,
    statusDetail: s.status_detail,
    title: s.title ?? null,
    currentTask,
    taskProgress: tasks.length ? { done, total: tasks.length } : null,
    lastPrompt: s.last_prompt,
    lastMessage: s.last_message,
    openTool: mainOpen?.tool_name ?? null,
    openToolSince: mainOpen?.started_at ?? null,
    startedAt: s.started_at,
    lastEventAt: s.last_event_at,
    endedAt: s.ended_at,
    endReason: s.end_reason,
    failureReason: s.failure_reason,
    tokens: total,
    toolCalls,
    toolFailures,
    waitingMs: s.waiting_ms,
    openApproval: appr ? approvalView(appr) : null,
    reply: replyView(s),
    context: contextOf(s.id),
    desk: deskView(s.id),
    // A Desk chat stops at once (interrupt), with no hook needed.
    stop: deskView(s.id)?.alive ? 'available' : s.stop_requested ? 'requested' : s.stop_gate ? 'available' : null,
    pause: !s.pause_requested ? (s.stop_gate === 2 ? 'available' : null) : (mainRow?.pause_told ?? 0) >= s.pause_requested ? 'told' : 'requested',
    agents
  }
}

/** Sessions shown on the Live Overview: not ended in the last day, or ended in the last 30 minutes. */
// Temp folders of Linux and macOS (there /tmp and /var are links into /private).
const TEMP_ROOTS = ['/tmp/', '/private/tmp/', '/var/folders/', '/private/var/folders/']
/** Sessions run in the system temp folder are tools probing Claude Code (e.g. a usage-limit checker that runs
 *  `claude` with "Reply" in Temp/claude-limits-*), not work. Kept off the live views; History and Analytics keep them. */
export function isBackgroundProject(projectId: string | null | undefined) {
  return !!projectId && (projectId.includes('/appdata/local/temp/') || TEMP_ROOTS.some(t => projectId.startsWith(t)))
}
const NOT_BACKGROUND_SQL = (col: string, source: string) => `${source} <> '${NESTED}' AND ${col} NOT LIKE '%/appdata/local/temp/%' ${TEMP_ROOTS.map(t => `AND ${col} NOT LIKE '${t}%'`).join(' ')}`

/** Not a chat opened and closed again with nothing asked, or an old usage check of our own. `s` = sessions. One that
 *  still runs counts, and so does one with work but no stored text (prompt storage off). */
export const USED_SESSION_SQL = `(s.status NOT IN ('ended', 'idle') OR s.turns > 0 OR COALESCE(s.title, '') <> '' OR COALESCE(s.last_prompt, '') <> ''
  OR EXISTS (SELECT 1 FROM messages x WHERE x.session_id = s.id) OR EXISTS (SELECT 1 FROM tool_calls x WHERE x.session_id = s.id)
  OR EXISTS (SELECT 1 FROM usage x WHERE x.session_id = s.id))`

/** A New Chat stays as long as its Claude Code runs, however long it has been quiet. */
export function liveSessionIds(now = Date.now()): string[] {
  const db = useDb()
  return (db.prepare(`SELECT id FROM sessions
    WHERE ((status <> 'ended' AND (last_event_at > ? OR id IN (SELECT value FROM json_each(?)))) OR (status = 'ended' AND ended_at > ?)) AND ${NOT_BACKGROUND_SQL('project_id', 'source')}
    ORDER BY last_event_at DESC LIMIT 300`).all(now - 24 * 3600_000, JSON.stringify(runningDesks()), now - 30 * 60_000) as Row[]).map(r => r.id)
}

export function feedEvents(opts: { limit?: number, sessionId?: string, projectId?: string, before?: number, subagentTools?: boolean } = {}): ActivityEvent[] {
  const db = useDb()
  const where = [opts.subagentTools ? `e.kind = 'tool.started' AND e.agent_id IS NOT NULL` : `e.kind IN ('session.started','session.ended','prompt.submitted','approval.requested','agent.spawned','agent.finished','task.completed','turn.finished','turn.failed','tool.failed','compact','notice.input')`]
  const args: unknown[] = []
  if (opts.sessionId) {
    where.push('e.session_id = ?')
    args.push(opts.sessionId)
  }
  if (opts.projectId) {
    where.push('s.project_id = ?')
    args.push(opts.projectId)
  }
  if (!opts.sessionId && !opts.projectId) where.push(NOT_BACKGROUND_SQL('s.project_id', 's.source'))
  if (opts.before) {
    where.push('e.ts < ?')
    args.push(opts.before)
  }
  args.push(Math.min(opts.limit ?? 100, 500))
  return (db.prepare(`SELECT e.*, s.project_id, COALESCE(p.display_name, p.name) AS project_name
    FROM events e JOIN sessions s ON s.id = e.session_id LEFT JOIN projects p ON p.id = s.project_id
    WHERE ${where.join(' AND ')} ORDER BY e.ts DESC, e.id DESC LIMIT ?`).all(...args) as Row[]).map(eventView)
}
