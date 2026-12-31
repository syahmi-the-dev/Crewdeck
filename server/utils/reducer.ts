// The core: applies normalised events to the SQLite state. Runtime-neutral.
import { statSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import type { NormalisedEvent, OpenSession, UsageRecord } from '../adapters/types'
import { adapterFor } from '../adapters'
import type { ActivityEvent, Attachment, SessionStatus } from '#shared/types'
import { NESTED, WORKING_STATUSES, previewKind } from '#shared/types'
import { useDb } from './db'
import { gitChangedFiles } from './git'
import { maskDeep, maskTrim, trim } from './mask'
import { ensureProjectColor } from './palette'
import { getSettings } from './settings'
import { publish } from './bus'
import { buildSessionView, eventView, isBackgroundProject } from './views'

type Row = Record<string, any>

const FEED_KINDS = new Set([
  'session.started', 'session.ended', 'prompt.submitted', 'approval.requested', 'agent.spawned',
  'agent.finished', 'task.completed', 'turn.finished', 'turn.failed', 'tool.failed', 'compact', 'notice.input'
])

// ---------- projects ----------

/** Our own plan-usage check (`hook.mjs --limits`) runs Claude Code in this folder: not a chat of the user's. */
export const isUsageCheck = (cwd: unknown) => /[\\/]the-observer-limits[\\/]?$/.test(String(cwd ?? ''))

function normPath(p: string) {
  return p.replace(/\\/g, '/').replace(/\/+$/, '')
}

/** Claude Desktop's Code tab with no folder picked works in a new folder each time
 *  (…/Claude-Data/<app>/scratch-workspaces/<account>/<…>/scratch-<date>-<id>): all of them are one project. */
const SCRATCH_RE = /^(.*\/claude-data\/[^/]+\/scratch-workspaces)(?:\/|$)/i
export const SCRATCH_NAME = 'Claude Desktop (scratch)'
// A Claude Code worktree (`claude --worktree`, New Chat's "own git worktree", isolated agents) belongs to its repo's project;
// the session keeps the worktree as its own folder (sessions.cwd).
const WORKTREE_RE = /^(.*?)\/\.claude\/worktrees\/[^/]+(?:\/|$)/i
function projectRoot(cwd: string): string {
  const p = normPath(cwd)
  return SCRATCH_RE.exec(p)?.[1] ?? WORKTREE_RE.exec(p)?.[1] ?? p
}

/** A folder path as a project id: lowercased where folder names ignore case (Windows; macOS' usual disks), as it is on
 *  Linux, where "~/App" and "~/app" are two folders and two projects. */
export const folderKey = (p: string) => process.platform === 'linux' ? p : p.toLowerCase()
export function projectIdFor(cwd: string | null | undefined) {
  if (!cwd) return 'unknown'
  return folderKey(projectRoot(cwd))
}

function ensureProject(cwd: string | null | undefined, ts: number): string {
  const db = useDb()
  const id = projectIdFor(cwd)
  const root = cwd ? projectRoot(cwd) : 'unknown'
  const name = root === 'unknown' ? 'Unknown project' : SCRATCH_RE.test(`${root}/`) ? SCRATCH_NAME : root.split('/').filter(Boolean).pop() || root
  db.prepare(`INSERT INTO projects (id, root_path, name, created_at, last_activity_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET last_activity_at = MAX(projects.last_activity_at, excluded.last_activity_at),
      hidden_at = CASE WHEN excluded.last_activity_at > projects.hidden_at THEN NULL ELSE projects.hidden_at END`)
    .run(id, root, name, ts, ts)
  ensureProjectColor(id, name)
  return id
}

/** Projects → Add project / New Chat: a folder added by hand (before any session ran there), with an optional title. */
export function addProject(path: string, title: string | null): { id: string, path: string } {
  const id = ensureProject(path, Date.now())
  if (title) useDb().prepare('UPDATE projects SET display_name = ? WHERE id = ?').run(title, id)
  return { id, path: normPath(path) }
}

// ---------- status helpers ----------

function setStatus(sessionId: string, status: SessionStatus, ts: number, detail: string | null = null) {
  const db = useDb()
  const s = db.prepare('SELECT status, status_since FROM sessions WHERE id = ?').get(sessionId) as Row
  if (!s) return
  if (s.status === status) {
    db.prepare('UPDATE sessions SET status_detail = ? WHERE id = ?').run(detail, sessionId)
    return
  }
  let waited = 0
  if (s.status === 'needs_approval') waited = Math.max(0, ts - s.status_since)
  if (s.status === 'your_turn') waited = Math.min(Math.max(0, ts - s.status_since), getSettings().idleMinutes * 60_000)
  db.prepare('UPDATE sessions SET status = ?, status_since = ?, status_detail = ?, waiting_ms = waiting_ms + ? WHERE id = ?')
    .run(status, ts, detail, waited, sessionId)
}

/** Working sub-state from the main agent's open tool calls. */
function recomputeWorking(sessionId: string, ts: number) {
  const db = useDb()
  const open = db.prepare('SELECT tool_name, input_summary FROM tool_calls WHERE session_id = ? AND agent_id = ? AND ended_at IS NULL ORDER BY started_at DESC')
    .all(sessionId, sessionId) as Row[]
  const spawn = open.find(t => t.tool_name === 'Agent' || t.tool_name === 'Task')
  if (spawn) return setStatus(sessionId, 'waiting_subagent', ts, spawn.input_summary)
  if (open.length) return setStatus(sessionId, 'running_tool', ts, open[0].tool_name)
  // An approval answered for a background subagent after the turn ended: the main agent is not thinking.
  const last = db.prepare("SELECT kind FROM events WHERE session_id = ? AND kind IN ('turn.finished', 'prompt.submitted') ORDER BY ts DESC, id DESC LIMIT 1").get(sessionId) as Row | undefined
  if (last?.kind === 'turn.finished') {
    const bg = workingSubagents(sessionId)
    return setStatus(sessionId, bg ? 'waiting_subagent' : 'your_turn', ts, bg ? `${bg} background subagent${bg > 1 ? 's' : ''} working` : null)
  }
  setStatus(sessionId, 'thinking', ts, null)
}

/** `status_detail` while Claude Code compacts the conversation (Thinking; sessionPhase() on the page words it). */
const COMPACTING = { auto: 'Compacting', manual: 'Compacting (/compact)' }
const isCompacting = (s: Row) => s.status === 'thinking' && Object.values(COMPACTING).includes(s.status_detail)
/** Compaction is over: /compact runs between turns, an automatic one mostly in the middle of one. */
function endCompacting(s: Row, ts: number) {
  if (!isCompacting(s)) return
  if (s.status_detail === COMPACTING.auto) return recomputeWorking(s.id, ts)
  const bg = workingSubagents(s.id)
  setStatus(s.id, bg ? 'waiting_subagent' : 'your_turn', ts, bg ? `${bg} background subagent${bg > 1 ? 's' : ''} working` : null)
}

/** One line of the session's conversation (text already masked). */
function addMessage(sessionId: string, ts: number, role: 'user' | 'assistant', via: 'ide' | 'observer' | null, text: string, attachments?: Attachment[]) {
  useDb().prepare('INSERT INTO messages (session_id, ts, role, via, text, attachments) VALUES (?, ?, ?, ?, ?, ?)')
    .run(sessionId, ts, role, via, text, attachments?.length ? JSON.stringify(attachments) : null)
}

function workingSubagents(sessionId: string): number {
  return (useDb().prepare("SELECT COUNT(*) AS n FROM agents WHERE session_id = ? AND is_main = 0 AND status IN ('working','needs_approval')").get(sessionId) as Row).n
}

/** A turn ended or a new prompt came: close open approvals, except those of background subagents still running
 *  (their request still waits in Claude Code and can be answered after the main turn ends). */
function endTurnApprovals(sessionId: string, ts: number) {
  useDb().prepare(`UPDATE approvals SET resolved_at = ?, outcome = 'superseded' WHERE session_id = ? AND resolved_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM agents g WHERE g.id = approvals.agent_id AND g.session_id = approvals.session_id AND g.is_main = 0 AND g.status IN ('working','needs_approval'))`).run(ts, sessionId)
}

/** A tool call ended: close the approval it waited for. A New Chat's approval names its call (tool_use_id), so another
 *  call that ran in parallel leaves it open; a hook's PermissionRequest names none and closes with any call. */
function resolveToolApprovals(sessionId: string, agentId: string | null, toolId: string | null, ts: number, outcome: string) {
  const db = useDb()
  db.prepare('UPDATE approvals SET resolved_at = ?, outcome = ? WHERE session_id = ? AND (? IS NULL OR agent_id = ?) AND resolved_at IS NULL AND (tool_use_id IS NULL OR tool_use_id = ?)')
    .run(ts, outcome, sessionId, agentId, agentId, toolId)
  return (db.prepare('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ? AND resolved_at IS NULL').get(sessionId) as Row).n as number
}

function resolveApprovals(sessionId: string, agentId: string | null, ts: number, outcome: string) {
  const db = useDb()
  if (agentId) {
    db.prepare('UPDATE approvals SET resolved_at = ?, outcome = ? WHERE session_id = ? AND agent_id = ? AND resolved_at IS NULL').run(ts, outcome, sessionId, agentId)
  } else {
    db.prepare('UPDATE approvals SET resolved_at = ?, outcome = ? WHERE session_id = ? AND resolved_at IS NULL').run(ts, outcome, sessionId)
  }
  return (db.prepare('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ? AND resolved_at IS NULL').get(sessionId) as Row).n as number
}

/** Approve or deny from the dashboard. The waiting hook picks the decision up and returns it
 *  to Claude Code. Returns false when the hook is no longer waiting. */
export function decideApproval(id: number, behavior: 'allow' | 'deny', data: { answers?: Record<string, string>, message?: string } = {}): boolean {
  const db = useDb()
  const now = Date.now()
  const a = db.prepare('SELECT session_id, agent_id FROM approvals WHERE id = ? AND resolved_at IS NULL AND decision IS NULL AND remote_until > ?').get(id, now) as Row | undefined
  if (!a) return false
  db.transaction(() => {
    // Not masked: the hook hands these words to Claude exactly as typed. Retention deletes them with the row.
    db.prepare('UPDATE approvals SET decision = ?, decision_data = ?, resolved_at = ?, outcome = ? WHERE id = ?')
      .run(behavior, Object.keys(data).length ? JSON.stringify(data) : null, now, behavior === 'allow' ? (data.answers ? 'answered' : 'allowed') : 'denied', id)
    const open = (db.prepare('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ? AND resolved_at IS NULL').get(a.session_id) as Row).n
    if (a.agent_id && a.agent_id !== a.session_id) {
      db.prepare("UPDATE agents SET status = 'working' WHERE id = ? AND status = 'needs_approval'").run(a.agent_id)
    }
    const s = db.prepare('SELECT status FROM sessions WHERE id = ?').get(a.session_id) as Row
    if (!open && s?.status === 'needs_approval') recomputeWorking(a.session_id, now)
  })()
  publishSession(a.session_id)
  return true
}

/** A title chosen for a session (Rename in Crewdeck, or /rename in a New Chat). Empty: back to Claude's own title,
 *  which comes again with the next generated one. */
export function renameSession(sessionId: string, titleIn: string) {
  const title = maskTrim(titleIn.replace(/\s+/g, ' ').trim(), 120)
  const n = useDb().prepare('UPDATE sessions SET title = COALESCE(?, title), title_custom = ? WHERE id = ?').run(title || null, title ? 1 : 0, sessionId).changes
  if (n) publishSession(sessionId)
  return n > 0
}

/** A New Chat's permission request answered somewhere else (the Claude app over Remote Control): Claude Code sent
 *  `control_cancel_request` for it. Closed as "elsewhere"; the session goes back to working. */
export function approvalAnsweredElsewhere(requestId: string) {
  const db = useDb()
  const now = Date.now()
  const a = db.prepare('SELECT id, session_id, agent_id FROM approvals WHERE request_id = ? AND resolved_at IS NULL').get(requestId) as Row | undefined
  if (!a) return
  db.transaction(() => {
    db.prepare("UPDATE approvals SET resolved_at = ?, outcome = 'elsewhere' WHERE id = ?").run(now, a.id)
    if (a.agent_id && a.agent_id !== a.session_id) db.prepare("UPDATE agents SET status = 'working' WHERE id = ? AND status = 'needs_approval'").run(a.agent_id)
    const open = (db.prepare('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ? AND resolved_at IS NULL').get(a.session_id) as Row).n
    const st = db.prepare('SELECT status FROM sessions WHERE id = ?').get(a.session_id) as Row
    if (!open && st?.status === 'needs_approval') recomputeWorking(a.session_id, now)
  })()
  publishSession(a.session_id)
}

/** A waiting Stop hook picked up a reply typed in the dashboard and is about to wake Claude with it.
 *  No UserPromptSubmit fires for a wake-up, so record it here as the user's prompt. */
export function deliverReply(sessionId: string, text: string, files: Attachment[] = []) {
  const db = useDb()
  const now = Date.now()
  const settings = getSettings()
  let feed: ActivityEvent | null = null
  db.transaction(() => {
    // reply_until stays: it marks that this session's hook can take replies (queue mode).
    db.prepare('UPDATE sessions SET reply_waiter = NULL, reply_text = NULL, reply_files = NULL, stop_requested = NULL, pause_requested = NULL, last_prompt = ?, last_event_at = ? WHERE id = ?')
      .run(settings.storePrompts ? maskTrim(text, 500) : '[prompt storage off]', now, sessionId)
    addMessage(sessionId, now, 'user', 'observer', settings.storePrompts ? maskTrim(text, 4000)! : '[prompt storage off]', settings.storePrompts ? files : [])
    endTurnApprovals(sessionId, now)
    db.prepare("UPDATE agents SET status = 'working' WHERE id = ?").run(sessionId)
    setStatus(sessionId, 'thinking', now)
    const summary = settings.storePrompts ? `Reply from Crewdeck: ${maskTrim(text, 140)}` : 'Reply from Crewdeck'
    const info = db.prepare("INSERT INTO events (ts, runtime, session_id, agent_id, kind, tool_name, summary, tone, payload) SELECT ?, runtime, id, NULL, 'prompt.submitted', NULL, ?, 'info', NULL FROM sessions WHERE id = ?")
      .run(now, summary, sessionId)
    feed = eventView(db.prepare('SELECT e.*, p.id AS project_id, COALESCE(p.display_name, p.name) AS project_name FROM events e JOIN sessions s ON s.id = e.session_id LEFT JOIN projects p ON p.id = s.project_id WHERE e.id = ?').get(info.lastInsertRowid) as Row)
  })()
  publishSession(sessionId)
  if (feed) publish('event', feed)
}

/** A tool call whose hook waits for the answer (installed with --stop). If Stop was pressed, that call never runs:
 *  close it, stop that agent (the main one → Your turn) and tell the hook to end the turn. The flag stays until the
 *  turn ends or a new prompt comes, so every agent of the session stops at its next tool call. */
/** A subagent stopped without a SubagentStop (TaskStop, or stop_task from a Desk chat): Stopped, its open calls closed. */
/** A background shell or Monitor task ended (its notification, TaskStop). */
function endBgTask(sid: string, taskId: string, ts: number) {
  useDb().prepare('UPDATE bg_tasks SET ended_at = ? WHERE session_id = ? AND task_id = ? AND ended_at IS NULL').run(ts, sid, taskId)
}

export function markAgentStopped(sid: string, agentId: string, ts: number): boolean {
  const db = useDb()
  const stopped = db.prepare("UPDATE agents SET status = 'stopped', ended_at = ? WHERE id = ? AND session_id = ? AND is_main = 0 AND status IN ('working','needs_approval')")
    .run(ts, agentId, sid).changes
  if (!stopped) return false
  db.prepare('UPDATE tool_calls SET ended_at = ? WHERE session_id = ? AND agent_id = ? AND ended_at IS NULL').run(ts, sid, agentId)
  resolveApprovals(sid, agentId, ts, 'superseded')
  return true
}

export function stopAtTool(sessionId: string, agentId: string | null): boolean {
  const db = useDb()
  const s = db.prepare('SELECT stop_requested FROM sessions WHERE id = ?').get(sessionId) as Row | undefined
  if (!s?.stop_requested) return false
  const now = Date.now()
  const sub = !!agentId && agentId !== sessionId
  db.transaction(() => {
    db.prepare("UPDATE tool_calls SET ended_at = ?, ok = 0, error = 'Stopped from Crewdeck' WHERE session_id = ? AND agent_id = ? AND ended_at IS NULL")
      .run(now, sessionId, sub ? agentId : sessionId)
    if (sub) db.prepare("UPDATE agents SET status = 'stopped', ended_at = COALESCE(ended_at, ?) WHERE id = ?").run(now, agentId)
    else setStatus(sessionId, 'your_turn', now, 'Stopped from Crewdeck')
  })()
  publishSession(sessionId)
  return true
}

const PAUSE_MAIN = 'The user pressed Pause in Crewdeck dashboard. Do not stop abruptly: finish the step you are on, then start no new work. '
  + 'Your running subagents get the same request and will return with a report: wait for them, do not start new ones. '
  + 'Then write a short summary of what is done, what is in progress and what is left, end your turn and wait for the user.'
const PAUSE_SUB = 'The user pressed Pause in Crewdeck dashboard. Do not stop abruptly: finish the step you are on, start no new work, '
  + 'and return now with a short report of what is done and what is left.'

/** Pause pressed in the dashboard: every agent of the session is handed the instruction once, with its next tool
 *  call, which still runs (unlike Stop). Returns the text for this agent, or null. The request ends with the turn
 *  or a new prompt; `pause_told` older than the request does not count, so a later Pause tells the agent again. */
export function pauseAtTool(sessionId: string, agentId: string | null): string | null {
  const db = useDb()
  const s = db.prepare('SELECT pause_requested FROM sessions WHERE id = ?').get(sessionId) as Row | undefined
  if (!s?.pause_requested) return null
  const sub = !!agentId && agentId !== sessionId
  const told = db.prepare('UPDATE agents SET pause_told = ? WHERE id = ? AND session_id = ? AND COALESCE(pause_told, 0) < ?')
    .run(Date.now(), sub ? agentId : sessionId, sessionId, s.pause_requested).changes
  if (!told) return null
  if (sub) return PAUSE_SUB
  // The main agent has it: show that in the session's conversation and in Live activity.
  const now = Date.now()
  addMessage(sessionId, now, 'user', 'observer', 'Pause the work: finish the step you are on, then stop and wait for me.')
  const info = db.prepare("INSERT INTO events (ts, runtime, session_id, agent_id, kind, tool_name, summary, tone, payload) SELECT ?, runtime, id, NULL, 'prompt.submitted', NULL, 'Pause from Crewdeck: handed to the agent', 'info', NULL FROM sessions WHERE id = ?")
    .run(now, sessionId)
  const feed = eventView(db.prepare('SELECT e.*, p.id AS project_id, COALESCE(p.display_name, p.name) AS project_name FROM events e JOIN sessions s ON s.id = e.session_id LEFT JOIN projects p ON p.id = s.project_id WHERE e.id = ?').get(info.lastInsertRowid) as Row)
  publishSession(sessionId)
  publish('event', feed)
  return PAUSE_MAIN
}

// ---------- usage ----------

export function applyUsage(sessionId: string, records: UsageRecord[]) {
  if (!records.length) return 0
  const db = useDb()
  const stmt = db.prepare(`INSERT INTO usage (message_id, session_id, agent_id, ts, model, effort, input, output, cache_read, cache_write, cache_write_1h)
    VALUES (@messageId, @sessionId, @agentId, @ts, @model, @effort, @input, @output, @cacheRead, @cacheWrite, @cacheWrite1h)
    ON CONFLICT(message_id) DO UPDATE SET
      input = MAX(usage.input, excluded.input),
      output = MAX(usage.output, excluded.output),
      cache_read = MAX(usage.cache_read, excluded.cache_read),
      cache_write = MAX(usage.cache_write, excluded.cache_write),
      cache_write_1h = MAX(usage.cache_write_1h, excluded.cache_write_1h),
      agent_id = CASE WHEN excluded.agent_id <> excluded.session_id THEN excluded.agent_id ELSE usage.agent_id END`)
  let model: string | null = null
  for (const r of records) {
    stmt.run({ cacheWrite1h: 0, ...r, sessionId, agentId: r.agentId ?? sessionId })
    if (!r.agentId && r.model) model = r.model
  }
  if (model) db.prepare('UPDATE sessions SET model = ? WHERE id = ?').run(model, sessionId)
  return records.length
}

/** Reads new token usage for a session's main transcript and its active subagents. */
export function refreshUsage(sessionId: string, opts: { agentIds?: string[], publishUpdate?: boolean } = {}) {
  const db = useDb()
  const s = db.prepare('SELECT runtime, transcript_path FROM sessions WHERE id = ?').get(sessionId) as Row | undefined
  if (!s) return
  const adapter = adapterFor(s.runtime)
  if (!adapter.readUsage) return
  let n = 0
  try {
    const main = adapter.readUsage({ sessionId, agentId: null, transcriptPath: s.transcript_path, sessionTranscriptPath: s.transcript_path })
    n += applyUsage(sessionId, main.records)
    if (main.customTitle) n += db.prepare('UPDATE sessions SET title = ?, title_custom = 1 WHERE id = ? AND (title IS NOT ? OR title_custom = 0)').run(maskTrim(main.customTitle, 120), sessionId, maskTrim(main.customTitle, 120)).changes
    else if (main.title) n += db.prepare('UPDATE sessions SET title = ? WHERE id = ? AND title IS NOT ? AND title_custom = 0').run(maskTrim(main.title, 120), sessionId, maskTrim(main.title, 120)).changes
    const agents = opts.agentIds?.length
      ? db.prepare(`SELECT id, transcript_path FROM agents WHERE session_id = ? AND is_main = 0 AND id IN (${opts.agentIds.map(() => '?').join(',')})`).all(sessionId, ...opts.agentIds) as Row[]
      : db.prepare('SELECT id, transcript_path FROM agents WHERE session_id = ? AND is_main = 0 AND (status = ? OR ended_at > ?)').all(sessionId, 'working', Date.now() - 120_000) as Row[]
    for (const a of agents) {
      n += applyUsage(sessionId, adapter.readUsage({ sessionId, agentId: a.id, transcriptPath: a.transcript_path, sessionTranscriptPath: s.transcript_path }).records)
    }
  } catch (err) {
    console.warn('[observer] usage read failed', sessionId, (err as Error).message)
  }
  if (n && opts.publishUpdate !== false) publishSession(sessionId)
}

// ---------- publishing ----------

export function publishSession(sessionId: string) {
  const view = buildSessionView(sessionId)
  if (!view || view.source === NESTED || isBackgroundProject(view.projectId)) return
  publish('session', view)
  alertOnChange(view)
}

// ---------- new sessions ----------

function insertSession(n: { id: string, runtime: string, cwd?: string | null, source?: string | null, model?: string | null, permissionMode?: string | null,
  status: SessionStatus, transcriptPath?: string | null, startedAt: number, lastEventAt: number }) {
  const db = useDb()
  const projectId = ensureProject(n.cwd, n.lastEventAt)
  db.prepare(`INSERT INTO sessions (id, runtime, project_id, source, model, permission_mode, status, status_since, transcript_path, started_at, last_event_at, cwd)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(n.id, n.runtime, projectId, n.source ?? 'unknown', n.model ?? null, n.permissionMode ?? null,
      n.status, n.lastEventAt, n.transcriptPath ?? null, n.startedAt, n.lastEventAt, n.cwd ? normPath(n.cwd) : null)
  db.prepare('INSERT OR IGNORE INTO agents (id, session_id, parent_id, is_main, type, status, started_at) VALUES (?, ?, NULL, 1, ?, ?, ?)')
    .run(n.id, n.id, 'Session', 'working', n.startedAt)
}

/** Sessions that were open before the first hook event (openSessions.ts). One already known keeps what the hooks said. */
export function addOpenSessions(list: OpenSession[], now = Date.now()): number {
  const db = useDb()
  const idleBefore = now - getSettings().idleMinutes * 60_000
  let n = 0
  for (const o of list) {
    if (isUsageCheck(o.cwd) || db.prepare('SELECT 1 FROM sessions WHERE id = ?').get(o.sessionId)) continue
    db.transaction(() => insertSession({
      id: o.sessionId, runtime: o.runtime, cwd: o.cwd, transcriptPath: o.transcriptPath, startedAt: o.startedAt,
      // Working: seen at work now. Waiting: since its last activity; Idle at once when that is long ago, so no waiting time is made up.
      status: o.working ? 'thinking' : o.lastActivityAt < idleBefore ? 'idle' : 'your_turn', lastEventAt: o.working ? now : o.lastActivityAt
    }))()
    refreshUsage(o.sessionId, { publishUpdate: false }) // title, model and tokens
    publishSession(o.sessionId)
    n++
  }
  return n
}

// ---------- main entry ----------

const lastUsageRead = new Map<string, number>()

export function applyEvent(ev: NormalisedEvent): void {
  const db = useDb()
  let nested = false
  const settings = getSettings()
  let feed: ActivityEvent | null = null

  const tx = db.transaction(() => {
    const ts = ev.ts
    const sid = ev.sessionId
    let s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sid) as Row | undefined
    if (!s) {
      // A New Chat has its row before its first hook, so a "Desk" session no one knows only inherited OBSERVER_DESK: a chat
      // ran `claude` in its shell. Not after /clear, whose hook can come before the chat's own line.
      const inherited = ev.source === 'Desk' && !ev.rawKind.startsWith('desk.') && ev.reason !== 'clear'
      insertSession({
        id: sid, runtime: ev.runtime, cwd: ev.cwd, source: inherited ? NESTED : ev.source, model: ev.model, permissionMode: ev.permissionMode,
        status: ev.kind === 'session.started' ? 'your_turn' : 'thinking', transcriptPath: ev.agentId ? null : ev.transcriptPath, startedAt: ts, lastEventAt: ts
      })
      s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sid) as Row
    } else {
      // First event had no cwd: move the session to its real project once one arrives.
      if (ev.cwd && s.project_id === 'unknown') {
        s.project_id = ensureProject(ev.cwd, ts)
        db.prepare('UPDATE sessions SET project_id = ? WHERE id = ?').run(s.project_id, sid)
      }
      if (ev.cwd && !s.cwd && !ev.agentId) db.prepare('UPDATE sessions SET cwd = ? WHERE id = ?').run(normPath(ev.cwd), sid)
      db.prepare('UPDATE projects SET last_activity_at = MAX(last_activity_at, ?) WHERE id = ?').run(ts, s.project_id)
    }
    nested = s.source === NESTED
    const stale = ts < s.last_event_at - 2000
    const isSub = !!ev.agentId && ev.agentId !== sid
    const agentKey = isSub ? ev.agentId! : sid

    db.prepare(`UPDATE sessions SET last_event_at = MAX(last_event_at, ?),
      permission_mode = COALESCE(?, permission_mode),
      transcript_path = COALESCE(?, transcript_path),
      model = COALESCE(?, model),
      source = CASE WHEN source = 'unknown' AND ? IS NOT NULL THEN ? ELSE source END
      WHERE id = ?`)
      .run(ts, stale ? null : ev.permissionMode ?? null, isSub ? null : ev.transcriptPath ?? null, ev.model ?? null, ev.source ?? null, ev.source ?? null, sid)

    if (ev.title && !isSub) db.prepare('UPDATE sessions SET title = ? WHERE id = ? AND title_custom = 0').run(maskTrim(ev.title, 120), sid)

    if (isSub && ev.kind !== 'agent.spawned' && ev.kind !== 'agent.finished') {
      db.prepare('INSERT OR IGNORE INTO agents (id, session_id, parent_id, is_main, type, status, started_at) VALUES (?, ?, ?, 0, ?, ?, ?)')
        .run(agentKey, sid, sid, ev.agentType || 'subagent', 'working', ts)
    }

    let summary = ''
    let tone: ActivityEvent['tone'] = 'neutral'
    let feedKind: string = ev.kind
    const tool = ev.tool

    switch (ev.kind) {
      case 'session.started': {
        db.prepare('UPDATE sessions SET ended_at = NULL, end_reason = NULL WHERE id = ?').run(sid)
        db.prepare("UPDATE agents SET status = 'working', ended_at = NULL WHERE id = ?").run(sid)
        if (!stale && ev.reason !== 'compact') setStatus(sid, 'your_turn', ts, null)
        else if (!stale && !isSub) {
          db.prepare('UPDATE sessions SET failure_reason = NULL WHERE id = ?').run(sid) // e.g. "Prompt is too long"
          endCompacting(s, ts)
        }
        summary = ev.reason === 'resume' ? 'Session resumed' : ev.reason === 'clear' ? 'Conversation cleared' : ev.reason === 'compact' ? 'Context compacted' : 'Session started'
        if (ev.reason === 'compact') feedKind = 'compact'
        tone = 'info'
        break
      }
      case 'prompt.submitted': {
        const prompt = ev.prompt ?? ''
        if (!stale) {
          endTurnApprovals(sid, ts)
          if (ev.bgTaskEnded) endBgTask(sid, ev.bgTaskEnded, ts)
          // Automated prompts restart work but keep the user's own last prompt on the card.
          if (!ev.automated) {
            db.prepare('UPDATE sessions SET last_prompt = ? WHERE id = ?')
              .run(settings.storePrompts ? maskTrim(prompt, 500) : '[prompt storage off]', sid)
            addMessage(sid, ts, 'user', 'ide', settings.storePrompts ? maskTrim(prompt, 4000)! : '[prompt storage off]', settings.storePrompts ? ev.attachments : [])
          }
          // A new prompt ends the current hook's wait. A queued reply stays: the next Stop hook delivers it.
          db.prepare('UPDATE sessions SET failure_reason = NULL, reply_waiter = NULL, stop_requested = NULL, pause_requested = NULL WHERE id = ?').run(sid)
          db.prepare("UPDATE agents SET status = 'working' WHERE id = ?").run(sid)
          setStatus(sid, 'thinking', ts)
        }
        summary = !settings.storePrompts ? (ev.automated ? 'Background notification' : 'Prompt submitted')
          : ev.automated ? maskTrim(prompt, 200)! : `Prompt: ${maskTrim(prompt, 140)}`
        tone = 'info'
        break
      }
      case 'tool.started': {
        if (!tool) break
        const id = tool.id ?? `${sid}:${ts}:${tool.name}`
        db.prepare('INSERT OR IGNORE INTO tool_calls (id, session_id, agent_id, tool_name, input_summary, started_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, sid, agentKey, tool.name, maskTrim(tool.summary, 300), ts)
        // Follows the installed hook: the Stop button shows only while tool calls wait for an answer.
        db.prepare('UPDATE sessions SET stop_gate = ? WHERE id = ?').run(ev.pausable ? 2 : ev.stoppable ? 1 : 0, sid)
        if (isSub) {
          db.prepare("UPDATE agents SET status = CASE WHEN status = 'needs_approval' THEN status ELSE 'working' END WHERE id = ?").run(agentKey)
        } else if (!stale && s.status !== 'needs_approval') {
          recomputeWorking(sid, ts)
        }
        summary = `${tool.name}${tool.summary ? `: ${maskTrim(tool.summary, 140)}` : ''}`
        break
      }
      case 'tool.finished':
      case 'tool.failed': {
        if (!tool) break
        const ok = ev.kind === 'tool.finished'
        const id = tool.id ?? null
        const existing = id ? db.prepare('SELECT started_at FROM tool_calls WHERE id = ?').get(id) as Row | undefined : undefined
        const err = ok ? null : maskTrim(tool.error, 500)
        if (existing) {
          db.prepare('UPDATE tool_calls SET ended_at = ?, duration_ms = ?, ok = ?, error = ? WHERE id = ?')
            .run(ts, tool.durationMs ?? Math.max(0, ts - existing.started_at), ok ? 1 : 0, err, id)
        } else {
          db.prepare('INSERT OR IGNORE INTO tool_calls (id, session_id, agent_id, tool_name, input_summary, started_at, ended_at, duration_ms, ok, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(id ?? `${sid}:${ts}:${tool.name}`, sid, agentKey, tool.name, maskTrim(tool.summary, 300), ts - (tool.durationMs ?? 0), ts, tool.durationMs ?? null, ok ? 1 : 0, err)
        }
        if (ok && tool.filePath) {
          db.prepare('INSERT INTO files_changed (session_id, agent_id, path, tool, ts) VALUES (?, ?, ?, ?, ?)').run(sid, agentKey, tool.filePath, tool.name, ts)
        }
        // Files a script made (Gallery): a path the shell command or its output names, changed during this call; and,
        // in a git repository, previewable files git sees as new or changed that changed during it (in the background).
        if (ok && (tool.name === 'Bash' || tool.name === 'PowerShell')) {
          const since = (existing?.started_at ?? ts - (tool.durationMs ?? 0)) - 2000
          const named = tool.mentionedFiles?.length ? scriptFiles(tool.mentionedFiles, ev.cwd, since) : []
          for (const path of named) {
            db.prepare('INSERT INTO files_changed (session_id, agent_id, path, tool, ts) VALUES (?, ?, ?, ?, ?)').run(sid, agentKey, path, tool.name, ts)
          }
          if (ev.cwd && !stale) recordRepoFiles(sid, agentKey, ev.cwd, since, ts, tool.name, named)
          if (!stale) recordPromptFolders(sid, agentKey, ts, tool.name)
        }
        if (ok && tool.tasks) {
          db.prepare('DELETE FROM tasks WHERE session_id = ?').run(sid)
          const ins = db.prepare('INSERT INTO tasks (session_id, task_id, title, active_form, status, position, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          tool.tasks.forEach((t, i) => ins.run(sid, t.id, maskTrim(t.title, 300), maskTrim(t.activeForm, 300), t.status, i, ts))
        }
        if (ok && tool.taskSteps) {
          const set = db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE session_id = ? AND task_id = ?')
          for (const id of tool.taskSteps.done ?? []) set.run('completed', ts, sid, id)
          if (tool.taskSteps.start) set.run('in_progress', ts, sid, tool.taskSteps.start)
        }
        if (ok && tool.taskSteps?.advance) {
          db.prepare("UPDATE tasks SET status = 'completed', updated_at = ? WHERE session_id = ? AND status = 'in_progress'").run(ts, sid)
          db.prepare("UPDATE tasks SET status = 'in_progress', updated_at = ? WHERE session_id = ? AND position = (SELECT MIN(position) FROM tasks WHERE session_id = ? AND status = 'pending')").run(ts, sid, sid)
        }
        if (ok && tool.taskUpdate) {
          const u = tool.taskUpdate
          const cur = db.prepare('SELECT * FROM tasks WHERE session_id = ? AND task_id = ?').get(sid, u.id) as Row | undefined
          if (cur) {
            db.prepare('UPDATE tasks SET status = COALESCE(?, status), title = COALESCE(?, title), active_form = COALESCE(?, active_form), updated_at = ? WHERE session_id = ? AND task_id = ?')
              .run(u.status ?? null, u.title ? maskTrim(u.title, 300) : null, u.activeForm ? maskTrim(u.activeForm, 300) : null, ts, sid, u.id)
          } else if (u.title) {
            const pos = (db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE session_id = ?').get(sid) as Row).n
            db.prepare('INSERT INTO tasks (session_id, task_id, title, active_form, status, position, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
              .run(sid, u.id, maskTrim(u.title, 300), maskTrim(u.activeForm, 300), u.status ?? 'pending', pos, ts)
          }
        }
        // The main agent stopped this subagent: no agent.finished will come for it. (Or a background shell / Monitor task.)
        if (ok && tool.stopAgentId) {
          markAgentStopped(sid, tool.stopAgentId, ts)
          endBgTask(sid, tool.stopAgentId, ts)
        }
        // A task left running in the background: the session wakes again when it ends.
        if (tool.bgTask) {
          db.prepare('INSERT OR IGNORE INTO bg_tasks (session_id, task_id, kind, label, started_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
            .run(sid, tool.bgTask.id, tool.bgTask.kind, maskTrim(tool.bgTask.label, 120), ts, tool.bgTask.expiresAt)
        }
        const denied = !ok && /denied|rejected|not allowed|permission/i.test(tool.error ?? '')
        const remaining = resolveToolApprovals(sid, isSub ? agentKey : null, id, ts, denied ? 'denied' : 'allowed')
        if (isSub) {
          db.prepare(`UPDATE agents SET status = 'working' WHERE id = ? AND status NOT IN ('completed','failed','stopped')
            AND NOT EXISTS (SELECT 1 FROM approvals a WHERE a.session_id = ? AND a.agent_id = agents.id AND a.resolved_at IS NULL)`).run(agentKey, sid)
        }
        if (!isSub && ok && tool.spawn?.agentId) {
          // The Agent call's result names the subagent: create its row if no SubagentStart came.
          db.prepare('INSERT OR IGNORE INTO agents (id, session_id, parent_id, is_main, type, status, started_at) VALUES (?, ?, ?, 0, ?, ?, ?)')
            .run(tool.spawn.agentId, sid, sid, tool.spawn.type, 'working', ts)
          db.prepare('UPDATE agents SET description = COALESCE(description, ?), spawn_tool_use_id = COALESCE(spawn_tool_use_id, ?) WHERE id = ? AND session_id = ?')
            .run(maskTrim(tool.spawn.description, 300), id, tool.spawn.agentId, sid)
          // Some subagents (e.g. web-fetch, ending through a handback) fire no SubagentStop:
          // a foreground Agent call returning is then the only end signal.
          if (tool.spawn.finished) {
            db.prepare("UPDATE agents SET status = 'completed', ended_at = COALESCE(ended_at, ?) WHERE id = ? AND session_id = ? AND status IN ('working','needs_approval')")
              .run(ts, tool.spawn.agentId, sid)
          }
        }
        if (!stale) {
          if (tool.interrupted && !isSub) {
            setStatus(sid, 'your_turn', ts, 'Interrupted')
          } else if (s.status === 'needs_approval') {
            if (remaining === 0) recomputeWorking(sid, ts)
          } else if ((WORKING_STATUSES as string[]).includes(s.status) || s.status === 'unresponsive' || s.status === 'idle') {
            recomputeWorking(sid, ts)
          }
        }
        if (ok) {
          summary = `${tool.name}${tool.summary ? `: ${maskTrim(tool.summary, 140)}` : ''}`
          tone = 'neutral'
        } else {
          summary = `${tool.name} ${tool.interrupted ? 'interrupted' : 'failed'}${tool.error ? `: ${trim(err, 140)}` : ''}`
          tone = denied ? 'warn' : 'bad'
        }
        break
      }
      case 'approval.requested': {
        // A Desk chat's permission requests come from its driver (with the stdio request id); an older hook may
        // report the same request too: skip that copy.
        if (!ev.desk && deskView(sid)?.alive) break
        const name = tool?.name ?? 'tool'
        const detail = `${name}${tool?.summary ? `: ${maskTrim(tool.summary, 200)}` : ''}`
        // A hook that sent a decisionId waits for a browser decision until remote_until.
        // Fresh events only: one drained from the spool has no hook waiting any more.
        const remote = ev.desk || (!stale && settings.remoteApproval && ev.decisionId && Date.now() - ts < 5000)
        // IDE / Desktop show their own prompt alongside the waiting hook, so it can wait until answered.
        // A terminal may hold its prompt back while the hook waits: keep that wait short.
        const src = (db.prepare('SELECT source FROM sessions WHERE id = ?').get(sid) as Row)?.source ?? ev.source
        // A Desk chat waits for the answer as long as its process runs.
        const waitSec = ev.desk ? 7 * 86400 : settings.remoteApprovalLong && src && src !== 'Terminal' && src !== 'unknown' ? 3600 : settings.remoteApprovalSeconds
        // The masked input lets the dashboard show the request in full (questions, options, command).
        // A plan (ExitPlanMode) is shown in full, rendered, so it may be long.
        const plan = name === 'ExitPlanMode'
        let input = tool?.input ? JSON.stringify(maskDeep(tool.input, plan ? 60_000 : 2000)) : null
        if (input && input.length > (plan ? 80_000 : 20_000)) input = null
        db.prepare('INSERT INTO approvals (session_id, agent_id, tool_name, input_summary, requested_at, request_id, remote_until, input_json, tool_use_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(sid, agentKey, name, maskTrim(tool?.summary, 300), ts, remote ? ev.decisionId : null, remote ? Date.now() + waitSec * 1000 : null, input, ev.desk ? tool?.id ?? null : null)
        if (remote && ev.decisionId) keepOriginal(ev.decisionId, tool?.input ?? {}, !!ev.desk)
        if (isSub) db.prepare("UPDATE agents SET status = 'needs_approval' WHERE id = ?").run(agentKey)
        if (!stale) setStatus(sid, 'needs_approval', ts, detail)
        summary = `Needs approval: ${detail}`
        tone = 'warn'
        break
      }
      case 'notice': {
        const type = ev.notificationType ?? ''
        summary = maskTrim(ev.message, 200) ?? type
        if (type === 'permission_prompt' && !stale) {
          const open = (db.prepare('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ? AND resolved_at IS NULL').get(sid) as Row).n
          if (!open) {
            db.prepare('INSERT INTO approvals (session_id, agent_id, tool_name, input_summary, requested_at) VALUES (?, ?, NULL, ?, ?)')
              .run(sid, agentKey, maskTrim(ev.message, 300), ts)
          }
          setStatus(sid, 'needs_approval', ts, s.status === 'needs_approval' ? s.status_detail : maskTrim(ev.message, 200))
        } else if (type === 'idle_prompt' && !stale) {
          if (!['failed', 'ended', 'needs_approval'].includes(s.status) && !isCompacting(s)) setStatus(sid, 'your_turn', ts, s.status_detail)
        } else if ((type === 'agent_needs_input' || type === 'elicitation_dialog' || type === 'elicitation_url_dialog') && !stale) {
          setStatus(sid, 'your_turn', ts, maskTrim(ev.message, 200))
          feedKind = 'notice.input'
          tone = 'warn'
        }
        break
      }
      case 'agent.spawned': {
        if (!ev.agentId || !ev.agentType) break // internal agents (empty type) are not shown
        const pending = db.prepare("SELECT id, input_summary FROM tool_calls WHERE session_id = ? AND tool_name IN ('Agent','Task') AND linked = 0 ORDER BY started_at ASC")
          .all(sid) as Row[]
        const match = pending.find(p => String(p.input_summary ?? '').startsWith(`${ev.agentType}:`)) ?? pending[0]
        let description: string | null = null
        if (match) {
          db.prepare('UPDATE tool_calls SET linked = 1 WHERE id = ?').run(match.id)
          const sum = String(match.input_summary ?? '')
          description = sum.includes(': ') ? sum.slice(sum.indexOf(': ') + 2) : sum || null
        }
        const exists = db.prepare('SELECT id FROM agents WHERE id = ?').get(ev.agentId)
        if (exists) {
          db.prepare("UPDATE agents SET status = 'working', ended_at = NULL, description = COALESCE(?, description) WHERE id = ?").run(description, ev.agentId)
        } else {
          db.prepare('INSERT INTO agents (id, session_id, parent_id, is_main, type, description, spawn_tool_use_id, status, started_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)')
            .run(ev.agentId, sid, sid, ev.agentType, description, match?.id ?? null, 'working', ts)
        }
        summary = `Started ${ev.agentType}${description ? `: ${description}` : ''}`
        tone = 'info'
        break
      }
      case 'agent.finished': {
        if (!ev.agentId) break
        const a = db.prepare('SELECT type FROM agents WHERE id = ?').get(ev.agentId) as Row | undefined
        if (!a) return // internal agent we never showed
        db.prepare("UPDATE agents SET status = CASE WHEN status = 'failed' THEN 'failed' ELSE 'completed' END, ended_at = ?, final_message = ?, transcript_path = COALESCE(?, transcript_path) WHERE id = ?")
          .run(ts, maskTrim(ev.message, 2000), ev.agentTranscriptPath ?? null, ev.agentId)
        resolveApprovals(sid, ev.agentId, ts, 'superseded')
        // Last background subagent done after the turn ended → back to the user. A foreground
        // subagent still has its Agent/Task call open; that call's PostToolUse resumes work instead.
        if (!stale && s.status === 'waiting_subagent') {
          const spawnOpen = db.prepare("SELECT 1 FROM tool_calls WHERE session_id = ? AND agent_id = ? AND ended_at IS NULL AND tool_name IN ('Agent','Task')").get(sid, sid)
          const bg = workingSubagents(sid)
          if (!spawnOpen) setStatus(sid, bg ? 'waiting_subagent' : 'your_turn', ts, bg ? `${bg} background subagent${bg > 1 ? 's' : ''} working` : null)
        }
        summary = `${a.type} finished`
        tone = 'good'
        break
      }
      case 'task.created': {
        if (!ev.task?.id) break
        const pos = (db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE session_id = ?').get(sid) as Row).n
        db.prepare(`INSERT INTO tasks (session_id, task_id, title, status, position, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)
          ON CONFLICT(session_id, task_id) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at`)
          .run(sid, ev.task.id, maskTrim(ev.task.title, 300), pos, ts)
        summary = `Task added: ${maskTrim(ev.task.title, 140)}`
        break
      }
      case 'task.completed': {
        if (!ev.task?.id) break
        const pos = (db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE session_id = ?').get(sid) as Row).n
        db.prepare(`INSERT INTO tasks (session_id, task_id, title, status, position, updated_at) VALUES (?, ?, ?, 'completed', ?, ?)
          ON CONFLICT(session_id, task_id) DO UPDATE SET status = 'completed', updated_at = excluded.updated_at`)
          .run(sid, ev.task.id, maskTrim(ev.task.title, 300), pos, ts)
        summary = `Task done: ${maskTrim(ev.task.title, 140)}`
        tone = 'good'
        break
      }
      case 'turn.finished': {
        if (!stale) {
          recordPromptFolders(sid, sid, ts, 'Bash') // what a background command finished after the last call
          // A New Chat whose Claude Code process died mid-turn: its subagents and open tools died with it.
          if (ev.rawKind === 'desk.ended') {
            db.prepare("UPDATE agents SET status = 'stopped', ended_at = COALESCE(ended_at, ?) WHERE session_id = ? AND is_main = 0 AND status IN ('working', 'needs_approval')").run(ts, sid)
            db.prepare('UPDATE tool_calls SET ended_at = ? WHERE session_id = ? AND ended_at IS NULL').run(ts, sid)
            db.prepare('UPDATE bg_tasks SET ended_at = ? WHERE session_id = ? AND ended_at IS NULL').run(ts, sid)
          }
          endTurnApprovals(sid, ts)
          db.prepare('UPDATE sessions SET last_message = ?, turns = turns + 1, stop_requested = NULL, pause_requested = NULL WHERE id = ?').run(maskTrim(ev.message, 12000), sid)
          if (ev.message) addMessage(sid, ts, 'assistant', null, maskTrim(ev.message, 12000)!)
          db.prepare('UPDATE tool_calls SET ended_at = ? WHERE session_id = ? AND agent_id = ? AND ended_at IS NULL').run(ts, sid, sid)
          // Background subagents can outlive the turn: the session is still busy until they finish.
          const bg = workingSubagents(sid)
          // The turn ended after the main agent was handed a Pause: say so on the card.
          const paused = !!s.pause_requested && ((db.prepare('SELECT pause_told FROM agents WHERE id = ?').get(sid) as Row | undefined)?.pause_told ?? 0) >= s.pause_requested
          // A background subagent still waiting for an approval keeps the session in Needs approval.
          const waiting = (db.prepare('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ? AND resolved_at IS NULL').get(sid) as Row).n
          if (waiting) setStatus(sid, 'needs_approval', ts, s.status_detail)
          else setStatus(sid, bg ? 'waiting_subagent' : 'your_turn', ts, bg ? `${bg} background subagent${bg > 1 ? 's' : ''} working` : paused ? 'Paused from Crewdeck' : ev.rawKind === 'interrupt' ? 'Interrupted' : ev.rawKind === 'desk.ended' ? 'Chat process ended mid-turn · send a message to resume' : null)
        }
        summary = !stale && s.status !== 'ended' && workingSubagents(sid) ? 'Turn finished — background subagents still working' : 'Finished — your turn'
        tone = 'good'
        break
      }
      case 'turn.failed': {
        if (isSub) {
          db.prepare("UPDATE agents SET status = 'failed', ended_at = COALESCE(ended_at, ?), final_message = COALESCE(final_message, ?) WHERE id = ?")
            .run(ts, maskTrim(ev.message || ev.error, 2000), agentKey)
          db.prepare('UPDATE tool_calls SET ended_at = ? WHERE session_id = ? AND agent_id = ? AND ended_at IS NULL').run(ts, sid, agentKey)
          resolveApprovals(sid, agentKey, ts, 'superseded')
          if (!stale && s.status === 'waiting_subagent') {
            const spawnOpen = db.prepare("SELECT 1 FROM tool_calls WHERE session_id = ? AND agent_id = ? AND ended_at IS NULL AND tool_name IN ('Agent','Task')").get(sid, sid)
            const bg = workingSubagents(sid)
            if (!spawnOpen) setStatus(sid, bg ? 'waiting_subagent' : 'your_turn', ts, bg ? `${bg} background subagent${bg > 1 ? 's' : ''} working` : null)
          }
          const subType = (db.prepare('SELECT type FROM agents WHERE id = ?').get(agentKey) as Row | undefined)?.type ?? (ev.agentType || 'Subagent')
          summary = `${subType} failed: ${maskTrim(ev.error, 160)}`
        } else {
          if (!stale) {
            db.prepare('UPDATE sessions SET failure_reason = ?, stop_requested = NULL, pause_requested = NULL WHERE id = ?').run(maskTrim(ev.error, 300), sid)
            db.prepare('UPDATE tool_calls SET ended_at = ? WHERE session_id = ? AND agent_id = ? AND ended_at IS NULL').run(ts, sid, sid)
            setStatus(sid, 'failed', ts, maskTrim(ev.error, 200))
          }
          summary = `Failed: ${maskTrim(ev.error, 160)}`
        }
        tone = 'bad'
        break
      }
      case 'compact': {
        const failed = ev.reason === 'failed' // only New Chat's stream tells (desk.ts)
        if (!stale && !isSub) {
          if (failed) endCompacting(s, ts)
          else setStatus(sid, 'thinking', ts, ev.reason === 'manual' ? COMPACTING.manual : COMPACTING.auto)
        }
        summary = failed ? 'Context not compacted' : 'Compacting the conversation'
        tone = failed ? 'warn' : 'info'
        break
      }
      case 'session.ended': {
        db.prepare('UPDATE sessions SET ended_at = ?, end_reason = ?, reply_waiter = NULL, reply_until = NULL, reply_text = NULL, stop_requested = NULL, pause_requested = NULL WHERE id = ?').run(ts, ev.reason ?? 'other', sid)
        db.prepare("UPDATE agents SET status = CASE WHEN is_main = 1 THEN 'completed' ELSE 'stopped' END, ended_at = COALESCE(ended_at, ?) WHERE session_id = ? AND status IN ('working','needs_approval')").run(ts, sid)
        db.prepare('UPDATE tool_calls SET ended_at = ? WHERE session_id = ? AND ended_at IS NULL').run(ts, sid)
        db.prepare('UPDATE bg_tasks SET ended_at = ? WHERE session_id = ? AND ended_at IS NULL').run(ts, sid)
        resolveApprovals(sid, null, ts, 'ended')
        setStatus(sid, 'ended', ts, ev.reason ?? null)
        summary = `Session ended${ev.reason ? ` (${ev.reason})` : ''}`
        break
      }
      default:
        summary = ev.rawKind
    }

    const { _observer, ...rest } = ev.raw as Row
    let payload = JSON.stringify(maskDeep(rest, 400))
    if (payload.length > 8000) payload = `${payload.slice(0, 8000)}…`
    const info = db.prepare('INSERT INTO events (ts, runtime, session_id, agent_id, kind, tool_name, summary, tone) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(ts, ev.runtime, sid, isSub ? agentKey : null, feedKind, tool?.name ?? null, summary, tone)
    db.prepare('INSERT INTO event_raw (event_id, payload) VALUES (?, ?)').run(info.lastInsertRowid, payload)
    // A subagent's tool calls go to the feed too (Activity → Subagent actions); the main agent's stay out.
    if (FEED_KINDS.has(feedKind) || (isSub && feedKind === 'tool.started')) {
      feed = eventView(db.prepare('SELECT e.*, p.id AS project_id, COALESCE(p.display_name, p.name) AS project_name FROM events e JOIN sessions s ON s.id = e.session_id LEFT JOIN projects p ON p.id = s.project_id WHERE e.id = ?').get(info.lastInsertRowid) as Row)
    }
  })
  tx()

  // Token usage: read after turns and subagents finish, and at most every 10 s while tools run.
  const now = Date.now()
  if (ev.kind === 'turn.finished' || ev.kind === 'turn.failed' || ev.kind === 'session.ended') {
    refreshUsage(ev.sessionId, { publishUpdate: false })
    lastUsageRead.set(ev.sessionId, now)
  } else if (ev.kind === 'agent.finished' && ev.agentId) {
    refreshUsage(ev.sessionId, { agentIds: [ev.agentId], publishUpdate: false })
  } else if ((ev.kind === 'tool.finished' || ev.kind === 'tool.failed') && now - (lastUsageRead.get(ev.sessionId) ?? 0) > 10_000) {
    refreshUsage(ev.sessionId, { publishUpdate: false })
    lastUsageRead.set(ev.sessionId, now)
  }

  publishSession(ev.sessionId)
  if (feed && !nested && !isBackgroundProject((feed as ActivityEvent).projectId)) publish('event', feed)
}

const repoBusy = new Set<string>()
function recordRepoFiles(sid: string, agentKey: string, cwd: string, since: number, ts: number, toolName: string, already: string[]) {
  const key = normPath(cwd).toLowerCase()
  if (repoBusy.has(key)) return // one look at a time per folder; the next shell call looks again
  repoBusy.add(key)
  const known = new Set(already.map(p => p.toLowerCase()))
  gitChangedFiles(cwd).then((files) => {
    const db = useDb()
    let n = 0
    for (const f of files ?? []) {
      if (!previewKind(f) || known.has(f.toLowerCase())) continue
      try { if (statSync(f).mtimeMs < since) continue } catch { continue }
      db.prepare('INSERT INTO files_changed (session_id, agent_id, path, tool, ts) VALUES (?, ?, ?, ?, ?)').run(sid, agentKey, f, toolName, ts)
      if (++n >= 50) break
    }
    if (n) publishSession(sid)
  }).catch(() => {}).finally(() => repoBusy.delete(key))
}

/** Forward slashes, with Git Bash "/c/x" and "~/x" as Windows paths. */
function hostPath(raw: string): string {
  const p = raw.replace(/\\/g, '/')
  const bash = process.platform === 'win32' && /^\/([a-zA-Z])\/(.*)$/.exec(p)
  if (bash) return `${bash[1]!.toUpperCase()}:/${bash[2]}`
  return p.startsWith('~/') ? `${homedir().replace(/\\/g, '/')}/${p.slice(2)}` : p
}

/** Of the paths a shell call named, the existing files changed since `since` (ms), resolved from `cwd`; Git Bash
 *  "/c/x" and "~/x" understood. Others (read, listed, or not there) are left out. */
function scriptFiles(paths: string[], cwd: string | null | undefined, since: number): string[] {
  const out = new Set<string>()
  for (const raw of paths) {
    let p = hostPath(raw)
    if (!isAbsolute(p)) {
      if (!cwd) continue
      p = resolve(cwd, p)
    }
    if (isNetworkPath(p) || linksToNetwork(p)) continue // named by a command, not by the user: never reach out for it
    try {
      const st = statSync(p)
      if (st.isFile() && st.mtimeMs >= since) out.add(normPath(p))
    } catch {}
  }
  return [...out]
}

// Folders the user's messages name ("put the assets in C:\\Assets", "in /Users/me/assets"): a script (Blender, Python)
// writes there without its command naming the files. Quoted paths may hold spaces, bare ones not. Where a path starts:
// Windows a drive, Git Bash's "/c/" or "~/"; macOS and Linux any "/name" or "~/" (only folders that exist count, and a
// URL's slashes never follow a space, so they are not taken).
const PATH_START = process.platform === 'win32' ? String.raw`(?:[A-Za-z]:[\\/]|\/[a-zA-Z]\/|~[\\/])` : String.raw`(?:\/(?=[^\s/"'\`])|~\/)`
const FOLDER_RE = new RegExp(String.raw`(["'\`])(${PATH_START}[^"'\`\n]{1,300}?)\1|(?:^|[\s(=])(${PATH_START}[^\s"'\`<>|*?;,()]{1,300})`, 'g')
export function promptFolders(texts: string[]): string[] {
  const tooWide = [homedir(), tmpdir()].map(p => normPath(p).toLowerCase())
  const out = new Map<string, string>()
  for (const text of texts) {
    for (const m of text.matchAll(FOLDER_RE)) {
      const p = normPath(hostPath((m[2] ?? m[3]!).replace(/[.:!]+$/, '')))
      const key = p.toLowerCase()
      // Not a whole drive, the home folder or a folder above it; nothing in the temp folder (working files).
      if (out.has(key) || /^[a-z]:$/.test(key) || tooWide.some(w => w === key || w.startsWith(`${key}/`)) || key.startsWith(`${tooWide[1]}/`)) continue
      try { if (statSync(p).isDirectory()) out.set(key, p) } catch {}
      if (out.size >= 5) return [...out.values()]
    }
  }
  return [...out.values()]
}

/** Previewable files under `dir` changed since `since` (ms). shortcut: 3 levels and 3000 entries; raise if a deeper output folder is missed. */
async function recentFiles(dir: string, since: number, depth = 3, left = { n: 3000 }): Promise<{ path: string, mtime: number }[]> {
  const out: { path: string, mtime: number }[] = []
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (left.n-- <= 0) break
    if (e.name.startsWith('.') || e.name === 'node_modules') continue
    const path = `${dir}/${e.name}`
    if (e.isDirectory()) { if (depth > 1) out.push(...await recentFiles(path, since, depth - 1, left)) } else if (e.isFile() && previewKind(e.name)) {
      const st = await stat(path).catch(() => null)
      if (st && st.mtimeMs >= since) out.push({ path, mtime: st.mtimeMs })
    }
  }
  return out
}

const foldersBusy = new Set<string>()
/** Files that appeared in those folders since the user's last message (in the background, once per version of a file). */
export async function recordPromptFolders(sid: string, agentKey: string, ts: number, toolName: string) {
  if (foldersBusy.has(sid)) return // one look at a time; the next shell call or the turn's end looks again
  foldersBusy.add(sid)
  try {
    await null // after the event's transaction
    const db = useDb()
    const said = db.prepare("SELECT ts, text FROM messages WHERE session_id = ? AND role = 'user' ORDER BY ts DESC LIMIT 30").all(sid) as { ts: number, text: string }[]
    let n = 0
    for (const dir of promptFolders(said.map(m => m.text))) {
      for (const f of await recentFiles(dir, said[0]!.ts)) {
        if (n >= 50) break
        if (db.prepare('SELECT 1 FROM files_changed WHERE session_id = ? AND path = ? COLLATE NOCASE AND ts >= ?').get(sid, f.path, f.mtime)) continue
        db.prepare('INSERT INTO files_changed (session_id, agent_id, path, tool, ts) VALUES (?, ?, ?, ?, ?)').run(sid, agentKey, f.path, toolName, Math.max(ts, Math.ceil(f.mtime)))
        n++
      }
    }
    if (n) publishSession(sid)
  } catch {} finally {
    foldersBusy.delete(sid)
  }
}

/** Server start: sessions recorded before scratch folders were grouped move into the one Claude Desktop (scratch)
 *  project, keeping their own folder in `sessions.cwd`; the per-folder project rows are hidden, not deleted. */
export function groupScratchProjects() {
  const db = useDb()
  const rows = db.prepare("SELECT id, root_path FROM projects WHERE id LIKE '%/claude-data/%/scratch-workspaces/%' AND hidden_at IS NULL").all() as { id: string, root_path: string }[]
  if (!rows.length) return 0
  const now = Date.now()
  db.transaction(() => {
    for (const r of rows) {
      const target = ensureProject(r.root_path, 0)
      if (target === r.id) continue
      db.prepare('UPDATE sessions SET cwd = COALESCE(cwd, ?), project_id = ? WHERE project_id = ?').run(r.root_path, target, r.id)
      db.prepare('UPDATE projects SET last_activity_at = MAX(last_activity_at, (SELECT last_activity_at FROM projects WHERE id = ?)) WHERE id = ?').run(r.id, target)
      db.prepare('UPDATE projects SET hidden_at = ? WHERE id = ?').run(now, r.id)
    }
  })()
  return rows.length
}
