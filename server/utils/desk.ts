// Crewdeck's session driver. New Chat starts Claude Code itself (headless `claude -p`, stream-JSON) and this
// module drives those sessions: prompts go in as real user turns, permission requests come back over stdio
// (`--permission-prompt-tool stdio`) and are answered from the dashboard, plus interrupt and model / permission-mode
// switches. What the dashboard shows still comes from the hooks, as for every other session: the process gets
// OBSERVER_DESK=1, so the hook reports it with source "Desk" and leaves its permission requests to this driver.
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { accessSync, constants, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { afterBridgeState, remoteLink, type RemoteLink, type RemoteLost } from '#shared/remoteLink'
import type { CommandInfo, ContextUsage, DeskBtw, DeskModel, DeskLive, DeskQueued, McpServerInfo } from '#shared/types'
import { NESTED } from '#shared/types'
import { HostChild, hostChats, listenHost, usesHost, type HostChat } from './deskHost'
import { withoutSkillNote } from '../adapters/claude-code'
import { readTranscriptChat } from '../adapters/claude-code/chat'
import { toLocalPath } from '../adapters/claude-code/transcript'

export const DESK_MODES = ['default', 'acceptEdits', 'plan', 'auto'] as const
export const DESK_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
const MODEL_RE = /^[\w.[\]-]{1,80}$/

interface Driven {
  id: string
  cwd: string
  child: ChildProcess
  model: string | null
  effort: string | null
  mode: string
  /** can_use_tool requests waiting for an answer: request id → the tool's input (sent back on allow). */
  pending: Map<string, Record<string, unknown>>
  /** Our own control requests waiting for Claude's answer: request id → what they change. */
  controls: Map<string, { what: Control, value?: string, done?: (r: any) => void }>
  /** The effort Claude Code really runs at (`get_settings` → `applied.effort`), also when none was chosen. */
  applied: string | null
  /** Ultracode (Claude Code's own switch beside the effort) is wanted; Claude Code keeps it off, but remembered, on a
   *  model without it. `ultraAvailable`: it can be on here (model, plan, settings), from `get_settings`. */
  ultracode: boolean
  ultraAvailable: boolean
  /** Slash commands and skills, from Claude Code's answer to `initialize`. */
  commands: CommandInfo[] | null
  /** The block being streamed (--include-partial-messages); `seq` counts finished messages. */
  live: DeskLive | null
  seq: number
  publishTimer: ReturnType<typeof setTimeout> | null
  /** Claude Code's own context count (`get_context_usage`), asked at start and after each turn. */
  context: ContextUsage | null
  /** /btw side questions and their answers, newest last (memory only). */
  btw: DeskBtw[]
  /** Remote Control: the claude.ai session link while it is on, also when the connection is lost (memory and chat host). */
  link: RemoteLink | null
  /** The next try to connect it again by ourselves, and when the last one was. */
  linkTimer?: ReturnType<typeof setTimeout>
  linkTried?: number
  /** Claude in Chrome is connected (its MCP server in Claude's init line). */
  chrome: boolean
  error: string | null
  exited: boolean
  /** Claude Code printed its first line: it really started. */
  started: boolean
  /** User messages written before it started, sent again if the start is retried. */
  unsent: unknown[]
  /** Our messages Claude has not taken in yet, by uuid (its `command_lifecycle` lines). `waits`: Claude said it is
   *  queued. */
  queued: Map<string, { ts: number, text: string, waits: boolean }>
  /** "Send now" pressed: shell commands go to the background too (subagents always do), until nothing waits any more. */
  sendNow?: boolean
  /** Start retries so far (Claude Code missing or busy, e.g. while npm updates it), and the timer of the next one. */
  attempt: number
  retryTimer?: ReturnType<typeof setTimeout>
  /** Started with --resume (a retried start uses the same). */
  resume: boolean
  /** Interrupt sent and its turn not yet ended. */
  interrupting: boolean
  /** The turn ended with an API error: shown as Failed when this fires, unless a hook said so or a new turn began. */
  failTimer?: ReturnType<typeof setTimeout>
  /** Closed from the dashboard (stdin ended), process not yet exited. */
  closing?: boolean
}

type Control = 'model' | 'mode' | 'effort' | 'ultracode' | 'init' | 'context' | 'btw' | 'settings' | 'ask' | 'mcp'
const driven = new Map<string, Driven>()

export interface DeskView { alive: boolean, model: string | null, effort: string | null, ultracode: boolean, ultraAvailable: boolean, mode: string, error: string | null, live: DeskLive | null, seq: number, btw: DeskBtw[], queued: DeskQueued[], remote: string | null, remoteLost: RemoteLost | null, chrome: boolean, movedTo?: string | null }

// The context window and auto-compact point Claude Code last reported (any Desk chat), used to judge other sessions,
// whose fill level comes from their transcript. Kept in the settings table (`context_window`).
export function contextWindow(): { max: number, compactAt: number | null } {
  const row = useDb().prepare('SELECT value FROM settings WHERE key = ?').get('context_window') as { value: string } | undefined
  try { if (row) return JSON.parse(row.value) } catch {}
  // Claude Code 2.1.351's defaults, measured: 1M window, auto-compact window 400k minus a 33k buffer.
  return { max: 1_000_000, compactAt: 367_000 }
}
/** Reads Claude Code's `get_context_usage` answer (detail "summary"). */
function toContext(r: any): ContextUsage | null {
  if (typeof r?.totalTokens !== 'number' || typeof r?.maxTokens !== 'number') return null
  const buffer = Array.isArray(r.categories) ? r.categories.find((c: any) => c?.id === 'autocompact_buffer')?.tokens : undefined
  const window = typeof r.autoWindowAhead === 'number' && r.autoWindowAhead < r.maxTokens ? r.autoWindowAhead : r.maxTokens
  const loaded = (yes: boolean) => Array.isArray(r.mcpTools) ? r.mcpTools.filter((t: any) => (t?.isLoaded !== false) === yes).length : undefined
  const counts: Record<string, number | undefined> = { mcp_tools: loaded(true), mcp_tools_deferred: loaded(false), memory_files: r.memoryFiles?.length, skills: r.skills?.includedSkills }
  const parts = (Array.isArray(r.categories) ? r.categories : [])
    .filter((c: any) => typeof c?.name === 'string' && typeof c.tokens === 'number' && c.tokens > 0 && ['used', 'deferred', 'buffer', 'free'].includes(c.kind))
    .map((c: any) => ({ id: String(c.id), name: c.name, tokens: c.tokens, kind: c.kind, count: counts[c.id] || undefined }))
  return { used: r.totalTokens, max: r.maxTokens, compactAt: typeof buffer === 'number' ? window - buffer : null, exact: true, asOf: Date.now(), parts }
}
/** Claude in Chrome connects after the chat starts: its MCP status says whether the chat can use the browser now. */
function askChrome(d: Driven) {
  const id = randomUUID()
  d.controls.set(id, { what: 'mcp' })
  write(d, { type: 'control_request', request_id: id, request: { subtype: 'mcp_status' } })
}
function askContext(d: Driven) {
  if (d.exited || d.closing) return
  const id = randomUUID()
  d.controls.set(id, { what: 'context' })
  write(d, { type: 'control_request', request_id: id, request: { subtype: 'get_context_usage', detail: 'summary' } })
}
export function deskContext(sessionId: string): ContextUsage | null {
  return driven.get(sessionId)?.context ?? null
}
export function deskView(sessionId: string): DeskView | null {
  const d = driven.get(sessionId)
  // /clear moved the chat's process to a new session: the old one points there (the panel follows).
  if (!d && movedTo.has(sessionId)) {
    let to = movedTo.get(sessionId)!
    for (let i = 0; i < 20 && movedTo.has(to); i++) to = movedTo.get(to)!
    return { alive: false, model: null, effort: null, ultracode: false, ultraAvailable: false, mode: 'default', error: null, live: null, seq: 0, btw: [], queued: [], remote: null, remoteLost: null, chrome: false, movedTo: to }
  }
  return d ? { alive: !d.exited && !d.closing, model: d.model, mode: d.mode, effort: d.applied ?? d.effort, ultracode: d.ultracode && d.ultraAvailable, ultraAvailable: d.ultraAvailable, error: d.error, live: d.exited ? null : d.live, seq: d.seq, btw: d.btw, queued: d.exited || d.closing ? [] : queuedView(d), remote: d.exited || d.closing || d.link?.lost ? null : d.link?.url ?? null, remoteLost: d.exited || d.closing ? null : d.link?.lost ?? null, chrome: !d.exited && !d.closing && d.chrome, movedTo: movedTo.get(sessionId) ?? null } : null
}
// Worded and cut like the prompt hook stores it, so the panel sees when the same message is in the conversation.
const queuedView = (d: Driven): DeskQueued[] => [...d.queued].map(([key, q]) => {
  const { text, attachments } = splitSentFiles(withoutSkillNote(q.text))
  return { key, ts: q.ts, text: maskTrim(text, 4000) ?? '', attachments, waits: q.waits }
})
const textOf = (msg: any) => typeof msg?.message?.content === 'string' ? msg.message.content as string : ''
/** Streaming sends many lines a second: publish the session at most every 250 ms. */
function publishSoon(d: Driven) {
  d.publishTimer ??= setTimeout(() => { d.publishTimer = null; publishSession(d.id) }, 250)
}

// Claude Code's answer to `initialize`: built-in commands have no source ending, skills end in "(user)", "(project)"…
function toCommands(list: unknown): CommandInfo[] {
  if (!Array.isArray(list)) return []
  return list.filter(c => typeof c?.name === 'string' && !c.name.startsWith('__') && !/^\(removed\)|^Renamed to/.test(c.description ?? ''))
    .map((c) => {
      const desc = String(c.description ?? '')
      const end = String(c.descriptionEnding ?? '')
      return {
        name: c.name,
        description: (end && desc.endsWith(end) ? desc.slice(0, -end.length) : desc).trim(),
        argumentHint: c.argumentHint || undefined,
        kind: end ? 'skill' as const : 'command' as const,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}
// The model picker's entries with their version ("Opus 5.5") and the effort each runs at when none is chosen, from
// the last `initialize` and `get_settings` answers (a chat or a probe). Older models ("overflow") are marked `older`.
// shortcut: one copy for all folders, though a project's settings can give other per-model efforts; key by folder if that bites.
let models: any[] | null = null
let seenSettings: any = null
/** Ultracode is allowed here (plan, settings); asked while a model with "xhigh" runs: only those have it (all 16 models
 *  tried, 2.1.358). */
let ultraAllowed = false
const hasUltra = (m: any) => Array.isArray(m?.supportedEffortLevels) && m.supportedEffortLevels.includes('xhigh')
function keepSettings(s: any) {
  seenSettings = s
  if (hasUltra(models?.find(m => m.resolvedModel === s?.applied?.model))) ultraAllowed = s.applied.ultracodeAvailable === true
}
function keepModels(list: unknown) {
  const main = Array.isArray(list) ? list.filter(m => typeof m?.value === 'string' && typeof m?.displayName === 'string') : []
  if (main.some(m => !m.overflow)) models = main
}
/** Effort a model runs at with no --effort: what Claude Code applied (default model), else the per-model or global effortLevel setting. */
function defaultEffort(m: any): string | null {
  const s = seenSettings
  if (!s || m.supportsEffort === false) return null
  if (s.applied?.model === m.resolvedModel && s.applied?.effort) return s.applied.effort
  return s.effective?.modelSettings?.[m.resolvedModel]?.effortLevel ?? s.effective?.effortLevel ?? null
}
export async function deskModels(): Promise<DeskModel[]> {
  if (!models || !seenSettings) await probeCommands(homedir()).catch(() => {})
  const main = models ?? []
  const named = (id: unknown) => main.find(m => m.value !== 'default' && m.resolvedModel === id)?.displayName
  return main.map(m => ({
    value: m.value,
    id: String(m.resolvedModel ?? m.value),
    label: m.value !== 'default' ? m.displayName : named(m.resolvedModel) ? `Default (${named(m.resolvedModel)})` : 'Default model',
    effort: defaultEffort(m),
    efforts: Array.isArray(m.supportedEffortLevels) ? m.supportedEffortLevels.map(String) : [],
    older: !!m.overflow,
    ultracode: ultraAllowed && hasUltra(m),
  }))
}
function askSettings(d: Driven) {
  if (d.exited || d.closing) return
  const id = randomUUID()
  d.controls.set(id, { what: 'settings' })
  write(d, { type: 'control_request', request_id: id, request: { subtype: 'get_settings' } })
}

const alive = (sessionId: string) => {
  const d = driven.get(sessionId)
  if (!d || d.exited || d.closing) throw createError({ statusCode: 409, statusMessage: 'This chat is not running in Crewdeck' })
  return d
}
/** Where `claude` is. On Windows the npm `claude.cmd` shim only runs `claude.exe` beside it, so the .exe is found and
 *  started directly (no shell, no quoting); an npm update briefly removes the shim, the exe is looked up again on each
 *  start. `CLAUDE_BIN` overrides (tests). Always a full path, also when nothing is there (the start then fails with ENOENT
 *  and is retried): a bare `claude` would run one lying in the project folder, through cmd.exe on Windows, and on macOS and
 *  Linux when the PATH has a relative folder (`./bin`, `node_modules/.bin`), which counts from the project folder. */
export function claudeExe(): string {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN
  if (process.platform !== 'win32') {
    const runs = (f: string) => { try { accessSync(f, constants.X_OK); return statSync(f).isFile() } catch { return false } }
    const own = join(homedir(), '.local', 'bin', 'claude')
    return (process.env.PATH ?? '').split(':').filter(p => isAbsolute(p)).map(p => join(p, 'claude')).find(runs) ?? own
  }
  const npmExe = (dir: string) => join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
  const dirs = (process.env.PATH ?? '').split(';').map(p => p.replace(/^"|"$/g, '')).filter(p => isAbsolute(p))
  const native = join(homedir(), '.local', 'bin', 'claude.exe')
  const found = [...dirs.flatMap(p => [join(p, 'claude.exe'), npmExe(p)]),
    npmExe(join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'npm')), native]
  return found.find(f => existsSync(f)) ?? native
}
/** Start Claude Code with `args` (each validated by the callers). */
function spawnClaude(args: string[], opts: SpawnOptions): ChildProcess {
  return spawn(claudeExe(), args, { ...opts, env: childEnv(opts.env), shell: false })
}

/** A New Chat's process on the chat host (it outlives a server restart), as the driver's child process. */
function spawnOnHost(id: string, args: string[], cwd: string): ChildProcess {
  const child = new HostChild(id)
  child.start({
    exe: claudeExe(), args, cwd,
    env: { OBSERVER_DESK: '1', CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: 'true', ...(process.env.OBSERVER_URL ? { OBSERVER_URL: process.env.OBSERVER_URL } : {}) },
  })
  return child as unknown as ChildProcess
}

// child.kill() would leave what Claude Code started running on Windows: end the whole tree.
const kill = (d: Driven) => {
  if (d.exited) return
  if (d.child instanceof HostChild) return void d.child.kill() // the host ends the tree
  if (!d.child.pid) return
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(d.child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  else d.child.kill()
}
const write = (d: Driven, obj: unknown) => d.child.stdin?.write(`${JSON.stringify(obj)}\n`)
/** A user message: also kept until Claude Code has started, so a retried start can send it again. */
const writeUser = (d: Driven, msgIn: object) => {
  const msg = { uuid: randomUUID(), ...msgIn }
  d.queued.set(msg.uuid, { ts: Date.now(), text: textOf(msg), waits: false })
  publishSoon(d)
  if (!d.started) d.unsent.push(msg)
  if (!d.retryTimer) write(d, msg)
}

/** Move a subagent the main agent waits on to the background (Ctrl+B in the terminal): it keeps working and reports
 *  when done, and the turn goes on, so queued messages are taken in. Refused or unknown to an older Claude Code: they
 *  wait for the subagent. Not `interrupt` with `send_now`: in `-p` that ends the subagent (measured, 2.1.357). */
const toBackground = (d: Driven, toolUseId: string) => void ask(d, { subtype: 'background_tasks', tool_use_id: toolUseId }).catch(() => {})

/** What the main agent waits on right now: its subagents, and after "Send now" its shell commands. */
function moveOpen(d: Driven) {
  const names = ['Agent', 'Task', ...(d.sendNow ? ['Bash', 'PowerShell'] : [])]
  const open = useDb().prepare('SELECT id FROM tool_calls WHERE session_id = ? AND agent_id = ? AND ended_at IS NULL AND tool_name IN (SELECT value FROM json_each(?))').all(d.id, d.id, JSON.stringify(names)) as { id: string }[]
  for (const t of open) toBackground(d, t.id)
}

function summarise(input: Record<string, unknown>, fallback: string | null): string | null {
  const v = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.description ?? input.skill ?? input.prompt ?? fallback
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').slice(0, 300) : null
}

function onLine(d: Driven, m: Record<string, any>) {
  // /clear: the same process goes on under a new session id (Claude Code writes a new transcript).
  if (typeof m.session_id === 'string' && m.session_id !== d.id && ID_RE.test(m.session_id)
    && (m.type === 'system' || m.type === 'assistant' || m.type === 'user' || m.type === 'result')) followClear(d, m.session_id)
  // /rename (or Rename in Crewdeck): the title Claude Code now uses for the session.
  if (m.type === 'system' && m.subtype === 'session_title_changed' && typeof m.title === 'string') {
    renameSession(typeof m.session_id === 'string' && ID_RE.test(m.session_id) ? m.session_id : d.id, m.title)
    return
  }
  if (m.type === 'system' && m.subtype === 'bridge_state') return setLink(d, afterBridgeState(d.link, m))
  if (m.type === 'control_request' && m.request?.subtype === 'can_use_tool') {
    const r = m.request
    const input = (r.input ?? {}) as Record<string, unknown>
    d.pending.set(m.request_id, input)
    // The tool call's PreToolUse hook came first, so it tells which agent asks.
    const call = r.tool_use_id ? useDb().prepare('SELECT agent_id FROM tool_calls WHERE id = ?').get(r.tool_use_id) as { agent_id: string } | undefined : undefined
    applyEvent({
      runtime: 'claude-code', kind: 'approval.requested', rawKind: 'can_use_tool', ts: Date.now(), sessionId: d.id,
      agentId: call && call.agent_id !== d.id ? call.agent_id : null, cwd: d.cwd,
      tool: { id: r.tool_use_id ?? null, name: r.tool_name, summary: summarise(input, r.description ?? null), input },
      decisionId: m.request_id, desk: true, raw: {},
    })
    return
  }
  // Claude Code no longer needs our answer: it came from the Claude app (Remote Control).
  if (m.type === 'control_cancel_request') {
    if (d.pending.delete(m.request_id)) approvalAnsweredElsewhere(m.request_id)
    return
  }
  if (m.type === 'control_response') {
    const r = m.response ?? {}
    const c = d.controls.get(r.request_id)
    if (!c) return
    d.controls.delete(r.request_id)
    if (c.what === 'ask') return c.done!(r)
    if (c.what === 'init') {
      d.commands = r.subtype === 'success' ? toCommands(r.response?.commands) : null
      keepModels(r.response?.models)
      askContext(d)
      askSettings(d)
      askChrome(d)
      keepChoice(d)
      // Remote Control was on when this chat's process ended, or in the chat this one was rewound from: on again.
      if (!d.link && (useDb().prepare('SELECT desk_remote FROM sessions WHERE id = ?').get(d.id) as { desk_remote?: number } | undefined)?.desk_remote) {
        remoteDesk(d.id, true).catch((err) => { d.error = `Remote Control not turned on again: ${(err as Error).message}`; publishSession(d.id) })
      }
    } else if (c.what === 'mcp') {
      if (r.subtype !== 'success') return
      const chrome = (r.response?.mcpServers ?? []).some((s: any) => s?.name === 'claude-in-chrome' && s?.status === 'connected')
      if (chrome === d.chrome) return
      d.chrome = chrome
    } else if (c.what === 'settings') {
      if (r.subtype !== 'success') return
      keepSettings(r.response)
      d.applied = r.response?.applied?.effort ?? null
      d.ultraAvailable = r.response?.applied?.ultracodeAvailable === true
      d.ultracode = r.response?.applied?.ultracodeRequested ?? d.ultracode
      keepChoice(d)
    } else if (c.what === 'btw') {
      const b = d.btw.find(x => x.id === c.value)
      if (!b) return
      if (r.subtype === 'success') b.response = maskTrim(String(r.response?.response ?? ''), 20000) || '(No answer)'
      else b.error = r.error_code === 'side_question_cancelled' ? 'Cancelled: the turn ended before the answer came. Ask again.' : String(r.error ?? 'No answer')
    } else if (c.what === 'context') {
      const ctx = r.subtype === 'success' ? toContext(r.response) : null
      if (!ctx) return
      d.context = ctx
      useDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run('context_window', JSON.stringify({ max: ctx.max, compactAt: ctx.compactAt }))
    } else if (r.subtype !== 'success') {
      d.error = `Could not change the ${c.what}: ${r.error ?? 'refused'}`
      if (c.what === 'ultracode') askSettings(d)
    }
    else if (c.what === 'model') {
      d.model = r.response?.model || c.value || d.model
      keepChoice(d)
      askSettings(d) // a per-model effort setting can change the effort too
    }
    else if (c.what === 'mode') d.mode = r.response?.mode || c.value || d.mode
    else if (c.what === 'effort') { d.applied = d.effort = c.value ?? null; keepChoice(d) }
    else if (c.what === 'ultracode') { d.ultracode = c.value === 'on'; keepChoice(d) }
    publishSession(d.id)
    return
  }
  // Our message waits behind a running turn. Claude takes it in after the current tool call, which for a foreground
  // subagent can be many minutes: move those to the background, also one that starts while the message still waits.
  if (m.type === 'command_lifecycle') {
    const q = d.queued.get(m.command_uuid)
    if (q && m.state !== 'queued') {
      d.queued.delete(m.command_uuid)
      if (!d.queued.size) d.sendNow = false
      publishSoon(d)
    } else if (q) {
      q.waits = true
      publishSoon(d)
      moveOpen(d)
    }
    return
  }
  if (m.type === 'system' && m.subtype === 'task_started' && d.queued.size && (m.subagent_type || d.sendNow) && !m.owned_by_subagent && m.tool_use_id) toBackground(d, m.tool_use_id)
  // /compact stopped or failed: no hook says so. A moment later, so the PreCompact hook of a quick failure comes first.
  if (m.type === 'system' && m.subtype === 'status' && m.compact_result === 'failed') {
    setTimeout(() => applyEvent({ runtime: 'claude-code', kind: 'compact', rawKind: 'desk.compact', reason: 'failed', ts: Date.now(), sessionId: d.id, agentId: null, cwd: d.cwd, raw: {} }), 1000)
  }
  if (m.type === 'system' && m.subtype === 'commands_changed') d.commands = toCommands(m.commands)
  // What Claude is writing right now, for the panel's live line (main agent only; subagents run in the background).
  if (m.type === 'stream_event' && !m.parent_tool_use_id) {
    const e = m.event ?? {}
    if (e.type === 'content_block_start') {
      const b = e.content_block ?? {}
      d.live = b.type === 'thinking' || b.type === 'redacted_thinking' ? { kind: 'thinking', text: '' }
        : b.type === 'text' ? { kind: 'text', text: '' }
        : b.type === 'tool_use' ? { kind: 'tool', text: String(b.name ?? '') } : d.live
      publishSoon(d)
    } else if (e.type === 'content_block_delta' && d.live) {
      const add = e.delta?.type === 'thinking_delta' ? e.delta.thinking : e.delta?.type === 'text_delta' ? e.delta.text : ''
      if (add && d.live.kind !== 'tool') {
        d.live = { kind: d.live.kind, text: maskTrim(d.live.text + add, 20000) ?? '' }
        publishSoon(d)
      }
    }
    return
  }
  // A finished message is in the transcript now: the panel reloads the conversation.
  if ((m.type === 'assistant' || m.type === 'user') && !m.parent_tool_use_id) {
    d.seq++
    publishSoon(d)
  }
  if (m.type === 'system' && m.subtype === 'init') {
    clearTimeout(d.failTimer) // a new turn
    d.model = m.model || d.model
    keepChoice(d)
    d.mode = m.permissionMode || d.mode
    d.chrome = Array.isArray(m.mcp_servers) && m.mcp_servers.some((s: any) => s?.name === 'claude-in-chrome' && s?.status === 'connected')
    publishSession(d.id)
  }
  // An interrupted turn fires no Stop hook: its result line is the only sign that it ended.
  if (m.type === 'result') {
    // Never confirmed as queued by the end of a turn: Claude has it (or is too old to say), so it waits no more.
    for (const [uuid, q] of d.queued) if (!q.waits) d.queued.delete(uuid)
    d.live = null
    publishSoon(d)
    askContext(d)
    askSettings(d) // effort or Ultracode may have been changed in the Claude app
    askChrome(d)
  }
  if (m.type === 'result' && d.interrupting) endInterrupted(d)
  // An API error's result says "success" with is_error (an interrupted one: "error_during_execution").
  else if (m.type === 'result' && m.is_error && m.subtype === 'success') failTurn(d, m)
  // Everything else (messages, tools, results) reaches the dashboard through the hooks and the transcript.
}

/** The permission mode Claude Code itself would start with in `cwd`: `permissions.defaultMode` from ~/.claude/settings.json,
 *  then the folder's .claude/settings.json and .claude/settings.local.json (later wins), else "default". Modes New Chat
 *  doesn't offer (e.g. bypassPermissions) count as "default". "auto" counts only from the user's own file: the folder's
 *  files are the repository's, and Claude Code ignores it there too. */
export function settingsMode(cwd: string): string {
  let mode = 'default'
  const files = [join(homedir(), '.claude', 'settings.json')]
  if (cwd && isAbsolute(cwd)) files.push(join(cwd, '.claude', 'settings.json'), join(cwd, '.claude', 'settings.local.json'))
  for (const [i, f] of files.entries()) {
    try {
      const m = JSON.parse(readPlain(f).toString('utf8'))?.permissions?.defaultMode
      if (typeof m === 'string' && m && (i === 0 || m !== 'auto')) mode = m
    } catch {}
  }
  return (DESK_MODES as readonly string[]).includes(mode) ? mode : 'default'
}

/** New Chat: start Claude Code in `cwd` and send the first prompt. Returns the session id (known before Claude starts). */
/** New Chats started with "own git worktree" whose process has not answered yet: id → Claude Code's `--worktree` name and
 *  the folder it was started from. A retry starts it the same way; after the first line the worktree exists and a
 *  resume runs in it (`sessions.cwd`). */
const worktrees = new Map<string, { name: string, from: string }>()
/** Rewind of the conversation: a new chat id → the session it forks and the transcript line to keep up to
 *  (`--resume <from> --resume-session-at <at> --fork-session`). Kept until the process answers, for a retry. */
const forks = new Map<string, { from: string, at: string }>()

export function startDesk(opts: { cwd?: unknown, model?: unknown, effort?: unknown, ultracode?: unknown, mode?: unknown, prompt?: unknown, worktreeRoot?: string | null }): string {
  const cwd = folderArg(opts.cwd)
  const model = String(opts.model ?? '').trim()
  if (model && !MODEL_RE.test(model)) throw createError({ statusCode: 400, statusMessage: 'Model name has characters that are not allowed' })
  const effort = (DESK_EFFORTS as readonly string[]).includes(String(opts.effort)) ? String(opts.effort) : null
  // "settings" (New Chat's default): the mode Claude Code's own settings give this folder.
  const mode = (DESK_MODES as readonly string[]).includes(String(opts.mode)) ? String(opts.mode) : settingsMode(cwd)
  const prompt = typeof opts.prompt === 'string' ? opts.prompt.trim() : ''
  if (!prompt || prompt.length > 100_000) throw createError({ statusCode: 400, statusMessage: 'Type the first message' })

  const id = randomUUID()
  // Own worktree: Claude Code (--worktree) makes <repo root>/.claude/worktrees/<name> on a new branch worktree-<name>
  // and works there (seen 2026-12-20, 2.1.353); the session's folder is that worktree, grouped under the repo's project.
  let sessionCwd = cwd
  if (opts.worktreeRoot) {
    const name = `chat-${id.slice(0, 8)}`
    worktrees.set(id, { name, from: cwd })
    sessionCwd = `${opts.worktreeRoot.replace(/[\\/]+$/, '')}/.claude/worktrees/${name}`
  }
  const d = spawnDesk(id, cwd, model || null, effort, opts.ultracode === true, mode, false)
  // Create the session row now, so its panel can open at once; the hooks fill in the rest as they arrive.
  applyEvent({ runtime: 'claude-code', kind: 'session.started', rawKind: 'desk.start', ts: Date.now(), sessionId: id, agentId: null, cwd: sessionCwd, source: 'Desk', model: model || null, permissionMode: mode, raw: {} })
  writeUser(d, { type: 'user', message: { role: 'user', content: prompt } })
  return id
}

// Claude in Chrome: `claude -p` ignores /chrome's "Enabled by default" (claudeInChromeDefaultEnabled in ~/.claude.json),
// so a Desk chat gets --chrome when that is on, like a terminal session would have it.
function chromeByDefault(): boolean {
  try { return JSON.parse(readFileSync(join(homedir(), '.claude.json'), 'utf8')).claudeInChromeDefaultEnabled === true } catch { return false }
}

// Asks the chat's Claude to rate what it asks approval for; ApprovalPrompt.vue shows it under the options. One line with
// no double quote or %: it may pass through cmd.exe. Claude Code records the system prompt once per conversation.
// Claude can't know what the dashboard draws (Markdown.vue).
/** File names in the answer are links to the code panel, which can only guess the folder of a bare name. */
const FILE_RULE = 'File paths in `backticks` are links: the user clicks one to open the file here. A bare name or a relative path often opens nothing, because it is looked up in the folder this chat started in. So whenever you mention an existing file, picture or other attachment to the user, write its full absolute path, also for files of this project and also in lists and tables: `C:/work/app/docs/notes.md:12`, never `notes.md` or `docs/notes.md`. One path per pair of backticks. Where a full path is too long to read well, use a link with the full path as its target: [notes.md](C:/work/app/docs/notes.md).'
const CHART_RULE = 'This chat draws ```mermaid blocks as diagrams (flowchart, sequence, gantt, pie, xychart, mindmap and others): use one when a picture explains it better than text.'
const RISK_RULE = 'When you ask the user with AskUserQuestion to approve or choose an action, rate its risk (low, medium, high or very high) and set metadata.source to risk:<level>|<short reason>, for example risk:high|deletes 3 remote branches. Crewdeck shows it under the options.'

// The next-step card: a tool of its own (scripts/nextStepMcp.mjs), always loaded and allowed, since it only shows buttons.
const NEXT_STEP_RULE = 'When your turn ends with something only the user can do, check or decide, call mcp__observer__next_step right before your closing message, so they can answer with one click.'
function nextStepArgs(): string[] {
  const script = resolve('scripts/nextStepMcp.mjs')
  const file = join(dataDir(), 'new-chat-mcp.json')
  if (!existsSync(script) || file.includes('"')) return []
  writeFileSync(file, JSON.stringify({ mcpServers: { observer: { type: 'stdio', command: process.execPath, args: [script], alwaysLoad: true } } }))
  return ['--mcp-config', file, '--allowedTools', 'mcp__observer__next_step']
}

/** Start (or, with `resume`, continue under the same session id) a Claude Code process for a Desk chat. */
function spawnDesk(id: string, cwd: string, model: string | null, effort: string | null, ultracode: boolean, mode: string, resume: boolean, attempt = 0): Driven {
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--permission-prompt-tool', 'stdio', '--permission-mode', mode, resume ? '--resume' : '--session-id', id,
    // Live text and a readable summary of Claude's thinking, as the Claude Code app shows them.
    '--include-partial-messages', '--thinking-display', 'summarized']
  if (model) args.push('--model', model)
  if (effort) args.push('--effort', effort)
  if (chromeByDefault()) args.push('--chrome')
  const nextStep = nextStepArgs()
  // Settings → Instructions for new chats. Claude Code keeps the system prompt a conversation began with, so a resumed chat
  // goes on with the text of its first start.
  const own = getSettings().newChatInstructions
  args.push(...nextStep, '--append-system-prompt', [CHART_RULE, FILE_RULE, RISK_RULE, ...(nextStep.length ? [NEXT_STEP_RULE] : [])].join(' ')
    + (own ? `\n\nThe user's own instructions for every chat started in Crewdeck:\n${own}` : ''))
  const wt = resume ? null : worktrees.get(id)
  if (wt) args.push('--worktree', wt.name)
  const fork = resume ? null : forks.get(id)
  if (fork) args.push('--resume', fork.from, '--resume-session-at', fork.at, '--fork-session')
  // Tests only (scripts/desk.test.mjs): extra settings, e.g. a hook entry that reports to a throwaway server.
  const extra = process.env.OBSERVER_DESK_SETTINGS
  if (extra && existsSync(extra) && !extra.includes('"')) args.push('--settings', extra)
  // Every value in args is validated by the callers; the folder goes in as the process cwd, not as text.
  const child = usesHost() ? spawnOnHost(id, args, cwd) : spawnClaude(args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { OBSERVER_DESK: '1', CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: 'true' } })
  const d = newDriven(id, cwd, child, model, effort, ultracode, mode, resume, attempt)
  wire(d)
  const init = randomUUID()
  d.controls.set(init, { what: 'init' })
  write(d, { type: 'control_request', request_id: init, request: { subtype: 'initialize' } })
  if (ultracode) sendUltracode(d, true) // before the first message, so that turn has it
  return d
}
function newDriven(id: string, cwd: string, child: ChildProcess, model: string | null, effort: string | null, ultracode: boolean, mode: string, resume: boolean, attempt: number): Driven {
  const d: Driven = { id, cwd, child, model, effort, ultracode, ultraAvailable: false, mode, resume, pending: new Map(), controls: new Map(), error: null, exited: false, started: false, unsent: [], queued: new Map(), attempt, interrupting: false, applied: null, commands: null, live: null, seq: 0, publishTimer: null, context: driven.get(id)?.context ?? null, btw: driven.get(id)?.btw ?? [], link: null, chrome: false }
  driven.set(id, d)
  isOurs(id)
  return d
}
/** Continued in Crewdeck: a run another chat had started is a New Chat of the user's now. */
const isOurs = (id: string) => useDb().prepare('UPDATE sessions SET source = \'Desk\' WHERE id = ? AND source = ?').run(id, NESTED)
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Old session id → the id the same chat process went on under after /clear (memory; the chat host's init line after a restart). */
const movedTo = new Map<string, string>()
function followClear(d: Driven, newId: string) {
  const old = d.id
  if (driven.get(newId) && driven.get(newId) !== d) return // another chat already runs it: not ours to take
  if (driven.get(old) === d) driven.delete(old)
  d.id = newId
  driven.set(newId, d)
  movedTo.set(old, newId)
  d.pending.clear()
  d.live = null
  d.btw = []
  d.context = null
  d.seq++
  const ts = Date.now()
  // The hooks report the same (SessionEnd reason "clear", SessionStart source "clear"); this makes it immediate.
  applyEvent({ runtime: 'claude-code', kind: 'session.started', rawKind: 'desk.clear', ts, sessionId: newId, agentId: null, cwd: d.cwd, source: 'Desk', model: d.model, permissionMode: d.mode, raw: {} })
  const prev = useDb().prepare('SELECT status FROM sessions WHERE id = ?').get(old) as { status: string } | undefined
  isOurs(newId)
  if (prev && prev.status !== 'ended') applyEvent({ runtime: 'claude-code', kind: 'session.ended', rawKind: 'desk.clear', ts, sessionId: old, agentId: null, cwd: d.cwd, reason: 'clear', raw: {} })
  keepChoice(d)
  moveRemote(old, newId) // the connection itself goes on (measured, 2.1.358)
  publishSession(old)
  publishSession(newId)
}

/** Read a chat process's output, and settle it when it ends. */
function wire(d: Driven) {
  const { cwd, child, resume, attempt } = d
  let buf = ''
  child.stdin!.on('error', () => {}) // EPIPE when it never started: handled by `ended`
  child.stdout!.on('data', (chunk) => {
    if (!d.started) { d.started = true; d.unsent = []; worktrees.delete(d.id); forks.delete(d.id) }
    buf += chunk
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!line) continue
      try { onLine(d, JSON.parse(line)) } catch (err) { console.error('[desk] bad line', (err as Error).message) }
    }
  })
  let stderr = ''
  child.stderr!.on('data', (chunk) => { stderr = (stderr + chunk).slice(-2000) })
  const ended = (code: number | null, err?: Error) => {
    if (d.exited) return
    d.exited = true
    d.pending.clear()
    d.link = null // it dies with the process; sessions.desk_remote remembers it was on, for a resume
    clearTimeout(d.linkTimer)
    d.chrome = false
    // cmd's "'claude' is not recognized…" takes two lines: prefer the line that says what is missing.
    const lines = stderr.trim().split('\n').map(l => l.trim()).filter(Boolean)
    const reason = err?.message || lines.find(l => MISSING_RE.test(l)) || lines.pop() || (code ? `Claude Code exited with code ${code}` : null)
    if (reason && (code || err)) d.error = reason
    const id = d.id // /clear may have moved the chat to a new session id
    if (driven.get(id) !== d) return publishSession(id)
    if (!d.started && !d.closing && (code || err)) {
      // Never started (Claude Code missing or being replaced by an update): try again, keeping the messages.
      const wait = START_RETRY_S[attempt]
      if (wait && MISSING_RE.test(reason ?? '')) {
        d.error = `Claude Code could not start (${reason}). Updating? Retrying in ${wait} s…`
        d.retryTimer = setTimeout(() => {
          if (driven.get(id) !== d || !d.retryTimer) return
          const next = spawnDesk(id, cwd, d.model, d.effort, d.ultracode, d.mode, resume, attempt + 1)
          for (const m of d.unsent) writeUser(next, m)
        }, wait * 1000)
      } else {
        failStart(d, reason ?? 'Claude Code did not start')
      }
    } else {
      // Died mid-turn (killed, crashed, closed while working): no Stop hook will come, so end the turn here.
      endDeadTurn(id)
      // Closed here: Claude's own SessionEnd hook does not always arrive (seen on 2.1.358). Unless the chat runs again.
      if (d.closing) setTimeout(() => {
        if (driven.get(id) !== d) return
        const s = useDb().prepare('SELECT status FROM sessions WHERE id = ?').get(id) as { status: string } | undefined
        if (s && s.status !== 'ended') applyEvent({ runtime: 'claude-code', kind: 'session.ended', rawKind: 'desk.closed', ts: Date.now(), sessionId: id, agentId: null, cwd: null, reason: 'other', raw: {} })
      }, 2000)
    }
    publishSession(id)
  }
  child.on('error', err => ended(null, err))
  child.on('exit', code => ended(code))
}

/** Server start with the chat host: New Chats still running there are picked up again. The host kept what this server
 *  missed: Claude's init line, its answer to `initialize` (commands, models) and the approval requests still open.
 *  Then chats shown as working that no longer run are settled. */
export async function restoreDesks() {
  if (usesHost()) {
    let list: HostChat[] = []
    try { list = await hostChats() } catch (err) { console.error('[desk] chat host not reachable:', (err as Error).message) }
    for (const c of list) {
      // After /clear the process runs under a newer session id: its newest init line says which.
      let sid = c.id
      try { const i = c.init ? JSON.parse(c.init)?.session_id : null; if (typeof i === 'string' && ID_RE.test(i)) sid = i } catch {}
      if (c.exited || driven.has(sid)) continue
      if (sid !== c.id) movedTo.set(c.id, sid)
      const s = useDb().prepare('SELECT permission_mode FROM sessions WHERE id = ?').get(sid) as { permission_mode: string | null } | undefined
      const kept = keptChoice(sid)
      const d = newDriven(sid, c.cwd, new HostChild(c.id, c.pid ?? undefined) as unknown as ChildProcess, kept.model, kept.effort, kept.ultracode, s?.permission_mode ?? 'default', true, 0)
      d.started = c.started
      setLink(d, c.link ?? (c.remote ? { url: c.remote, lost: null } : null))
      for (const q of c.queued ?? []) {
        try { d.queued.set(JSON.parse(q.line).uuid, { ts: q.ts, text: textOf(JSON.parse(q.line)), waits: true }) } catch {}
      }
      wire(d)
      const parse = (l: string) => { try { return JSON.parse(l) } catch { return null } }
      if (c.init) onLine(d, parse(c.init) ?? {})
      if (kept.model) { d.model = kept.model; keepChoice(d) } // that line may be from before the model was changed
      if (c.initId && c.initResponse) {
        d.controls.set(c.initId, { what: 'init' }) // its answer asks for context and settings again
        onLine(d, parse(c.initResponse) ?? {})
      } else {
        askContext(d)
        askSettings(d)
        askChrome(d)
      }
      // Their approval rows are in the database already. Claude still waits for these answers, so a row closed without
      // a decision opens again.
      for (const l of c.open) {
        const m = parse(l)
        if (!m?.request_id) continue
        d.pending.set(m.request_id, m.request?.input ?? {})
        keepOriginal(m.request_id, m.request?.input ?? {}, true)
        useDb().prepare('UPDATE approvals SET resolved_at = NULL, outcome = NULL, tool_use_id = ? WHERE request_id = ? AND decision IS NULL').run(m.request?.tool_use_id ?? null, m.request_id)
      }
      console.log(`[desk] picked up running chat ${c.id}`)
    }
    listenHost()
  }
  settleOrphanDesks()
}

// A start that dies before Claude Code prints anything, with an error that means "not there (yet)", is retried after
// these waits: an npm update of Claude Code removes it for up to ~5 min (seen 2026-12-19).
const START_RETRY_S = [5, 15, 30, 60, 120]
const MISSING_RE = /is not recognized|cannot find the path|\b(ENOENT|EBUSY|EPERM|EACCES|UNKNOWN)\b/
/** A Desk chat that could not start: keep its messages and show it Failed with the reason, stored so it outlasts a
 *  server restart (and raises the Windows alert). Sending again starts it anew. */
function failStart(d: Driven, reason: string) {
  const now = Date.now()
  d.unsent.forEach((m: any, i) => {
    const text = textOf(m)
    if (text) applyEvent({ runtime: 'claude-code', kind: 'prompt.submitted', rawKind: 'desk.unsent', ts: now - d.unsent.length + i, sessionId: d.id, agentId: null, cwd: d.cwd, prompt: text, raw: {} })
  })
  d.unsent = []
  applyEvent({ runtime: 'claude-code', kind: 'turn.failed', rawKind: 'desk.start', ts: now, sessionId: d.id, agentId: null, cwd: d.cwd, error: `Claude Code did not start: ${reason}`, raw: {} })
}

const WORKING = "('thinking', 'running_tool', 'waiting_subagent', 'needs_approval')"
const isWorking = (id: string) => !!useDb().prepare(`SELECT 1 FROM sessions WHERE id = ? AND status IN ${WORKING}`).get(id)
function endDeadTurn(id: string) {
  if (isWorking(id)) applyEvent({ runtime: 'claude-code', kind: 'turn.finished', rawKind: 'desk.ended', ts: Date.now(), sessionId: id, agentId: null, cwd: null, raw: {} })
}
/** Server start: Desk chats still shown as working had their process end with the previous server. */
export function settleOrphanDesks() {
  const rows = useDb().prepare(`SELECT id FROM sessions WHERE source = 'Desk' AND status IN ${WORKING}`).all() as { id: string }[]
  for (const r of rows) if (!driven.has(r.id)) endDeadTurn(r.id)
}

/** A Desk chat whose process ended (closed, or the server restarted): continue it with `claude --resume`. */
function resumeDesk(sessionId: string): Driven {
  const s = useDb().prepare('SELECT s.source, s.model, s.permission_mode, s.transcript_path, COALESCE(s.cwd, p.root_path) AS root_path FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?')
    .get(sessionId) as { source: string, model: string | null, permission_mode: string | null, transcript_path: string | null, root_path: string } | undefined
  if (s?.source !== 'Desk' && !driven.has(sessionId)) throw createError({ statusCode: 409, statusMessage: 'This chat is not running in Crewdeck' })
  const wt = worktrees.get(sessionId) // never started: its worktree may not exist yet
  if (wt) s!.root_path = wt.from
  if (!existsSync(s!.root_path)) throw createError({ statusCode: 400, statusMessage: `Folder not found: ${s.root_path}` })
  const prev = driven.get(sessionId)
  const model = prev?.model ?? keptChoice(sessionId).model
  const mode = prev?.mode ?? ((DESK_MODES as readonly string[]).includes(s.permission_mode ?? '') ? s.permission_mode! : 'default')
  // A chat that never started has no conversation to resume: start it under its id instead.
  return spawnDesk(sessionId, s.root_path, model, prev?.effort ?? keptChoice(sessionId).effort, prev?.ultracode ?? keptChoice(sessionId).ultracode, mode, Boolean(s.transcript_path) || prev?.started === true)
}

/** A prompt typed in the dashboard: a real user turn. Claude queues it if a turn is still running. */
export function sendDesk(sessionId: string, textIn: string) {
  const d = driven.get(sessionId)
  // Claude Code runs a skill typed at the start itself; one named later in the message gets a note.
  const skills = new Set((d?.commands ?? []).filter(c => c.kind === 'skill').map(c => c.name))
  const text = skills.size ? withSkillMentions(textIn, 'claude-code', skills) : textIn
  const msg = { type: 'user', message: { role: 'user', content: text } }
  if (d?.retryTimer) return writeUser(d, msg) // goes with the retried start
  if (d && !d.exited && !d.closing) return writeUser(d, msg)
  // Sent right after Close: resume only once the old process (and its SessionEnd hook) is gone.
  if (d && !d.exited) {
    d.child.once('exit', () => {
      try { writeUser(resumeDesk(sessionId), msg) } catch (err) { d.error = (err as Error).message; publishSession(sessionId) }
    })
    return
  }
  writeUser(resumeDesk(sessionId), msg)
}

/** Edit or Delete on a waiting message: Claude Code drops it from its queue, or says it has already taken it in (409).
 *  Returns it as typed (not masked, not cut), for the message box. The chat host forgets it by the `cancelled` line. */
export async function takeBackDesk(sessionId: string, key: string) {
  const d = alive(sessionId)
  const q = d.queued.get(key)
  const r = q ? await ask(d, { subtype: 'cancel_async_message', message_uuid: key }) : null
  if (!q || r?.cancelled !== true) throw createError({ statusCode: 409, statusMessage: 'Claude has already read this message' })
  d.queued.delete(key)
  publishSession(d.id)
  return splitSentFiles(withoutSkillNote(q.text))
}

/** "Send now" on a waiting message: the command Claude waits on goes on in the background, so Claude reads what waits at
 *  once (all of it, in order). One that is only just starting is moved when it has started (`task_started`). */
export function sendNowDesk(sessionId: string) {
  const d = alive(sessionId)
  if (![...d.queued.values()].some(q => q.waits)) throw createError({ statusCode: 409, statusMessage: 'Claude has already read this message' })
  d.sendNow = true
  moveOpen(d)
}

/** Called after the dashboard decided an approval: answer Claude if the request came from a Desk chat. */
export function decideDesk(requestId: string | null, behavior: 'allow' | 'deny', data: { answers?: Record<string, string>, message?: string } = {}): boolean {
  if (!requestId) return false
  for (const d of driven.values()) {
    const input = d.pending.get(requestId)
    if (!input || d.exited) continue
    d.pending.delete(requestId)
    const response = behavior === 'allow'
      ? { behavior: 'allow', updatedInput: data.answers ? { ...input, answers: data.answers } : input }
      : { behavior: 'deny', message: data.message || 'The user denied this in Crewdeck.' }
    write(d, { type: 'control_response', response: { subtype: 'success', request_id: requestId, response } })
    return true
  }
  return false
}

/** /btw: ask a side question. Claude answers from the chat's context in a separate request, without tools and without
 *  stopping the turn in progress; earlier answers go along as `history` for follow-ups. */
export function askBtw(sessionId: string, questionIn: unknown) {
  const question = typeof questionIn === 'string' ? questionIn.trim() : ''
  if (!question || question.length > 4000) throw createError({ statusCode: 400, statusMessage: 'Type a question (up to 4000 characters)' })
  const d = alive(sessionId)
  const history = d.btw.filter(b => b.response).slice(-5).map(b => ({ question: b.question, response: b.response }))
  const b: DeskBtw = { id: randomUUID(), question: maskTrim(question, 4000)!, response: null, error: null, ts: Date.now() }
  d.btw = [...d.btw, b].slice(-10)
  d.controls.set(b.id, { what: 'btw', value: b.id })
  write(d, { type: 'control_request', request_id: b.id, request: { subtype: 'side_question', question, history } })
  publishSession(sessionId)
  return b.id
}
/** Dismiss one /btw answer, or all of them. */
export function dismissBtw(sessionId: string, id?: string) {
  const d = driven.get(sessionId)
  if (!d) return
  d.btw = id ? d.btw.filter(b => b.id !== id) : []
  publishSession(sessionId)
}

export function interruptDesk(sessionId: string) {
  const d = alive(sessionId)
  d.interrupting = true
  // Claude answers at once; a running turn's result line comes with the answer. None: no turn was running, only the
  // status said so (its end was missed), and no result will ever come.
  void ask(d, { subtype: 'interrupt' }).then(() => setTimeout(() => {
    if (d.interrupting) endInterrupted(d)
  }, 2000), () => {})
}
function endInterrupted(d: Driven) {
  d.interrupting = false
  if (isWorking(d.id)) applyEvent({ runtime: 'claude-code', kind: 'turn.finished', rawKind: 'interrupt', ts: Date.now(), sessionId: d.id, agentId: null, cwd: d.cwd, raw: {} })
}
/** A turn that ended with an API error. The StopFailure hook reports it, except when Claude Code refuses the message
 *  itself (context full, auto-compact off; measured, 2.1.358): then this line is the only sign. The hook goes first.
 *  The refusal is so quick that its own prompt's hook can come after it, so a later prompt.submitted proves nothing. */
function failTurn(d: Driven, m: Record<string, any>) {
  const at = Date.now()
  clearTimeout(d.failTimer)
  d.failTimer = setTimeout(() => {
    const told = useDb().prepare("SELECT 1 FROM events WHERE session_id = ? AND agent_id IS NULL AND ts >= ? AND kind IN ('turn.finished', 'turn.failed')").get(d.id, at)
    if (told || !isWorking(d.id)) return
    const error = [m.api_error ?? m.api_error_type, m.result].filter(v => typeof v === 'string' && v).join(': ') || 'unknown'
    applyEvent({ runtime: 'claude-code', kind: 'turn.failed', rawKind: 'desk.result', ts: Date.now(), sessionId: d.id, agentId: null, cwd: d.cwd, error, raw: {} })
  }, 3000)
}

/** The model, effort and Ultracode a chat runs at, for when it goes on after Crewdeck was closed: they change only when the user
 *  changes them, not when a default does. */
function keepChoice(d: Driven) {
  useDb().prepare('UPDATE sessions SET desk_model = COALESCE(?, desk_model), desk_effort = COALESCE(?, desk_effort), desk_ultracode = ? WHERE id = ?')
    .run(d.model && d.model !== 'default' ? d.model : null, d.applied ?? d.effort, d.ultracode ? 1 : 0, d.id)
}
/** What a chat is resumed with: kept by keepChoice(), else (a chat from before that, or from the IDE) as its last turn ran. */
function keptChoice(id: string): { model: string | null, effort: string | null, ultracode: boolean } {
  const r = useDb().prepare(`SELECT COALESCE(s.desk_model, s.model) AS model, COALESCE(s.desk_effort,
    (SELECT u.effort FROM usage u WHERE u.session_id = s.id AND u.agent_id = s.id ORDER BY u.ts DESC LIMIT 1)) AS effort, s.desk_ultracode AS ultracode FROM sessions s WHERE s.id = ?`).get(id) as { model: string | null, effort: string | null, ultracode: number } | undefined
  return {
    model: r?.model && MODEL_RE.test(r.model) ? r.model : null,
    effort: (DESK_EFFORTS as readonly string[]).includes(r?.effort ?? '') ? r!.effort : null,
    ultracode: !!r?.ultracode
  }
}
function sendUltracode(d: Driven, on: boolean) {
  const request_id = randomUUID()
  d.controls.set(request_id, { what: 'ultracode', value: on ? 'on' : 'off' })
  write(d, { type: 'control_request', request_id, request: { subtype: 'apply_flag_settings', settings: { ultracode: on } } })
}
/** Ultracode on or off in a running chat, from the next turn. */
export function setUltracode(sessionId: string, on: unknown) {
  const d = alive(sessionId)
  const what = 'ultracode'
  if (typeof on !== 'boolean') throw createError({ statusCode: 400, statusMessage: `Not a valid ${what}` })
  d.error = null
  sendUltracode(d, on)
}
/** Switch a running chat's model, effort or permission mode; the next turn uses it. Applied when Claude confirms. */
export function setDesk(sessionId: string, what: 'model' | 'mode' | 'effort', value: unknown) {
  const d = alive(sessionId)
  const v = String(value ?? '').trim()
  const ok = what === 'model' ? MODEL_RE.test(v) : what === 'mode' ? (DESK_MODES as readonly string[]).includes(v) : (DESK_EFFORTS as readonly string[]).includes(v)
  if (!ok) throw createError({ statusCode: 400, statusMessage: `Not a valid ${what}` })
  const request_id = randomUUID()
  d.controls.set(request_id, { what, value: v })
  d.error = null
  // Effort has no control of its own: it is the effortLevel setting, applied as a flag-settings overlay. Sent alone it
  // turns Ultracode off (2.1.358).
  const request = what === 'model' ? { subtype: 'set_model', model: v }
    : what === 'mode' ? { subtype: 'set_permission_mode', mode: v }
    : { subtype: 'apply_flag_settings', settings: { effortLevel: v, ...(d.ultracode ? { ultracode: true } : {}) } }
  write(d, { type: 'control_request', request_id, request })
}

/** Send a control request to a running chat and wait for Claude Code's answer (its `response` payload). */
function ask(d: Driven, request: Record<string, unknown>, ms = 15_000): Promise<any> {
  return new Promise((resolve, reject) => {
    const id = randomUUID()
    const timer = setTimeout(() => {
      d.controls.delete(id)
      reject(createError({ statusCode: 504, statusMessage: 'Claude Code did not answer in time' }))
    }, ms)
    d.controls.set(id, {
      what: 'ask',
      done: (r) => {
        clearTimeout(timer)
        if (r.subtype === 'success') resolve(r.response ?? {})
        else reject(createError({ statusCode: 502, statusMessage: String(r.error ?? 'Claude Code refused') }))
      },
    })
    write(d, { type: 'control_request', request_id: id, request })
  })
}

/** Remote Control on or off for a running chat, like /remote-control in Claude Code: the same session is also shown
 *  in the Claude app and on claude.ai, where you can follow it, reply and approve. Returns the session link. */
export async function remoteDesk(sessionId: string, enabled: boolean): Promise<string | null> {
  const d = alive(sessionId)
  clearTimeout(d.linkTimer)
  // Turning off a lost connection can fail in Claude Code: it is off all the same.
  const r = await ask(d, { subtype: 'remote_control', enabled }, 60_000).catch((err) => { if (enabled || !d.link?.lost) throw err })
  const link = enabled ? remoteLink(r) : null
  if (enabled && !link) throw createError({ statusCode: 502, statusMessage: 'Claude Code did not return a session link' })
  useDb().prepare('UPDATE sessions SET desk_remote = ? WHERE id = ?').run(link ? 1 : 0, d.id)
  setLink(d, link)
  return link?.url ?? null
}
const RECONNECT_AFTER = 20_000
const RECONNECT_AGAIN = 10 * 60_000
/** Claude Code reported a change. After a lost connection we connect once more by ourselves, at most every 10 minutes;
 *  never when the session was taken over elsewhere or is no longer allowed, and then a resume doesn't either. */
function setLink(d: Driven, link: RemoteLink | null) {
  if (link === d.link) return
  d.link = link
  clearTimeout(d.linkTimer)
  if (link?.lost === 'dropped' && Date.now() - (d.linkTried ?? 0) > RECONNECT_AGAIN) {
    d.linkTimer = setTimeout(() => {
      if (d.exited || d.closing || !d.link?.lost) return
      d.linkTried = Date.now()
      remoteDesk(d.id, true).catch(() => {}) // stays "disconnected", with its button
    }, RECONNECT_AFTER)
  } else if (link?.lost && link.lost !== 'dropped') {
    useDb().prepare('UPDATE sessions SET desk_remote = 0 WHERE id = ?').run(d.id)
  }
  publishSession(d.id)
}
/** /clear and Rewind go on under a new id: Remote Control stays wanted there, and only there. */
function moveRemote(from: string, to: string) {
  const db = useDb()
  db.prepare('UPDATE sessions SET desk_remote = COALESCE((SELECT desk_remote FROM sessions WHERE id = ?), 0) WHERE id = ?').run(from, to)
  db.prepare('UPDATE sessions SET desk_remote = 0 WHERE id = ?').run(from)
}

/** Rename a session. A running New Chat is told too (control `rename_session`, like the IDE's rename), so Claude
 *  Code writes it to the transcript and /resume lists it under that name. */
export async function renameDesk(sessionId: string, titleIn: unknown) {
  const title = typeof titleIn === 'string' ? titleIn.replace(/\s+/g, ' ').trim() : ''
  if (title.length > 120) throw createError({ statusCode: 400, statusMessage: 'Up to 120 characters' })
  if (!renameSession(sessionId, title)) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  const d = driven.get(sessionId)
  if (title && d && !d.exited && !d.closing) await ask(d, { subtype: 'rename_session', title, source: 'host', session_id: sessionId }).catch(() => {})
}

/** /resume, or "Continue in New Chat": go on with an earlier Claude Code session (any source) as a New Chat, with
 *  `claude --resume` in its folder. The chat `fromId` (where /resume was typed) is closed. A session still open in a
 *  terminal or the IDE is refused: two programs on one session would mix their turns. */
export function continueDesk(targetIn: unknown, fromIdIn?: unknown): string {
  const target = String(targetIn ?? '')
  if (!ID_RE.test(target)) throw createError({ statusCode: 400, statusMessage: 'Pick a session' })
  const fromId = typeof fromIdIn === 'string' && ID_RE.test(fromIdIn) ? fromIdIn : null
  const s = useDb().prepare('SELECT s.runtime, s.source, s.status, s.model, s.permission_mode, s.transcript_path, COALESCE(s.cwd, p.root_path) AS root_path FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?')
    .get(target) as { runtime: string, source: string, status: string, model: string | null, permission_mode: string | null, transcript_path: string | null, root_path: string } | undefined
  if (!s || s.runtime !== 'claude-code') throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  const d = driven.get(target)
  if (d && !d.exited && !d.closing) { if (fromId && fromId !== target) closeIfAlive(fromId); return target } // already running here
  if (!d && s.source !== 'Desk' && !['ended', 'idle', 'unresponsive'].includes(s.status))
    throw createError({ statusCode: 409, statusMessage: `Still open in ${s.source === 'unknown' || s.source === NESTED ? 'another program' : s.source}: end it there first (/exit), or wait until it shows Idle` })
  if (!s.transcript_path) throw createError({ statusCode: 400, statusMessage: 'This session has no conversation to continue' })
  if (!existsSync(s.root_path)) throw createError({ statusCode: 400, statusMessage: `Folder not found: ${s.root_path}` })
  if (fromId && fromId !== target) closeIfAlive(fromId)
  const model = d?.model ?? keptChoice(target).model
  const mode = d?.mode ?? ((DESK_MODES as readonly string[]).includes(s.permission_mode ?? '') ? s.permission_mode! : settingsMode(s.root_path))
  spawnDesk(target, s.root_path, model, d?.effort ?? keptChoice(target).effort, d?.ultracode ?? keptChoice(target).ultracode, mode, true)
  publishSession(target)
  return target
}
// ---- Rewind (like Esc Esc / /rewind in Claude Code) ----
// Files: control `rewind_files {user_message_id, dry_run}`; Claude Code keeps checkpoints only when the process was
// started with CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING (every Desk chat since 2026-12-20). It restores what
// Write/Edit/NotebookEdit changed after that message (files a shell command changed are not tracked).
// Conversation: a fork that keeps the transcript up to the line before that message, under a new id; the old chat ends
// (reason "rewind") and the panel follows it like /clear. Both verified on Haiku 2026-12-20.
interface UserLine { uuid: string, parentUuid: string | null, ts: number, text: string }
function transcriptUserLines(path: string): UserLine[] {
  const out: UserLine[] = []
  let raw = ''
  try { raw = readFileSync(path, 'utf8') } catch { return out }
  for (const l of raw.split('\n')) {
    if (!l.includes('"type":"user"')) continue
    let m: any
    try { m = JSON.parse(l) } catch { continue }
    if (m.type !== 'user' || m.isMeta || m.isSidechain || typeof m.uuid !== 'string') continue
    const c = m.message?.content
    const text = typeof c === 'string' ? c
      : Array.isArray(c) && !c.some((b: any) => b?.type === 'tool_result') ? c.filter((b: any) => b?.type === 'text').map((b: any) => b.text).join('\n') : ''
    if (!text) continue
    out.push({ uuid: m.uuid, parentUuid: typeof m.parentUuid === 'string' ? m.parentUuid : null, ts: Date.parse(m.timestamp), text })
  }
  return out
}
/** The transcript line of a message from the `messages` table: the nearest user line in time (± 2 min), the one
 *  holding the message's first words first. */
function findUserLine(path: string, ts: number, text: string): UserLine {
  const want = text.replace(/\s+/g, ' ').trim().slice(0, 40)
  const near = transcriptUserLines(path).filter(l => Math.abs(l.ts - ts) < 120_000).sort((a, b) => Math.abs(a.ts - ts) - Math.abs(b.ts - ts))
  const hit = (want && near.find(l => l.text.replace(/\s+/g, ' ').includes(want))) || near[0]
  if (!hit) throw createError({ statusCode: 404, statusMessage: 'That message is not in the transcript' })
  return hit
}
const BUSY = ['thinking', 'running_tool', 'waiting_subagent']
function liveOrResumed(sessionId: string): Driven {
  const d = driven.get(sessionId)
  if (d && !d.exited && !d.closing) return d
  if (d && d.closing && !d.exited) throw createError({ statusCode: 409, statusMessage: 'The chat is closing: try again in a moment' })
  return resumeDesk(sessionId)
}

export interface RewindPlan { canRewind: boolean, error: string | null, filesChanged: string[], insertions: number, deletions: number, text: string, first: boolean }
/** Rewind a New Chat to just before one of your messages (`ts` of its `messages` row): `dryRun` says which files would
 *  change; `files` restores them; `conversation` forks the chat at that point (returns the new id). */
export async function rewindDesk(sessionId: string, body: { ts?: unknown, files?: unknown, conversation?: unknown, dryRun?: unknown }): Promise<RewindPlan | { id: string, files: { changed: number } | null, text: string }> {
  const db = useDb()
  const s = db.prepare('SELECT s.source, s.status, s.title, s.model, s.permission_mode, s.transcript_path, COALESCE(s.cwd, p.root_path) AS root_path FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?')
    .get(sessionId) as { source: string, status: string, title: string | null, model: string | null, permission_mode: string | null, transcript_path: string | null, root_path: string } | undefined
  if (!s) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  if (s.source !== 'Desk' && !driven.has(sessionId)) throw createError({ statusCode: 409, statusMessage: 'Rewind works in chats started from Crewdeck' })
  if (BUSY.includes(s.status)) throw createError({ statusCode: 409, statusMessage: 'Claude is working: wait until the turn ends, or Stop it' })
  if (!s.transcript_path) throw createError({ statusCode: 400, statusMessage: 'This chat has no conversation yet' })
  const ts = Number(body.ts)
  const msg = db.prepare("SELECT text FROM messages WHERE session_id = ? AND role = 'user' AND ts = ?").get(sessionId, ts) as { text: string } | undefined
  if (!msg) throw createError({ statusCode: 404, statusMessage: 'Message not found' })
  const line = findUserLine(toLocalPath(s.transcript_path) ?? s.transcript_path, ts, msg.text)

  if (body.dryRun === true) {
    const r = await ask(liveOrResumed(sessionId), { subtype: 'rewind_files', user_message_id: line.uuid, dry_run: true }, 30_000)
      .catch((e: any) => ({ canRewind: false, error: e?.statusMessage ?? String(e?.message ?? e) }))
    return {
      canRewind: r.canRewind === true, error: typeof r.error === 'string' ? r.error : null,
      filesChanged: Array.isArray(r.filesChanged) ? r.filesChanged.map((f: unknown) => String(f).replace(/\\/g, '/')) : [],
      insertions: Number(r.insertions) || 0, deletions: Number(r.deletions) || 0, text: msg.text, first: !line.parentUuid,
    }
  }
  const files = body.files === true
  const conversation = body.conversation === true
  if (!files && !conversation) throw createError({ statusCode: 400, statusMessage: 'Choose files, conversation or both' })
  let filesResult: { changed: number } | null = null
  if (files) {
    const d = liveOrResumed(sessionId)
    const dry = await ask(d, { subtype: 'rewind_files', user_message_id: line.uuid, dry_run: true }, 30_000)
    if (dry.canRewind !== true) throw createError({ statusCode: 409, statusMessage: dry.error || 'Claude Code has no checkpoint for that message' })
    await ask(d, { subtype: 'rewind_files', user_message_id: line.uuid, dry_run: false }, 60_000)
    filesResult = { changed: Array.isArray(dry.filesChanged) ? dry.filesChanged.length : 0 }
  }
  if (!conversation) { publishSession(sessionId); return { id: sessionId, files: filesResult, text: msg.text } }

  const prev = driven.get(sessionId)
  closeIfAlive(sessionId)
  const now = Date.now()
  const id = openFork(sessionId, s, prev, line.parentUuid, ts, 'desk.rewind', s.title) // no parent = the first message: a fresh chat
  movedTo.set(sessionId, id)
  moveRemote(sessionId, id) // connects once the new process answers `initialize`
  if (s.status !== 'ended') applyEvent({ runtime: 'claude-code', kind: 'session.ended', rawKind: 'desk.rewind', ts: now, sessionId, agentId: null, cwd: s.root_path, reason: 'rewind', raw: {} })
  publishSession(sessionId)
  publishSession(id)
  return { id, files: filesResult, text: msg.text }
}

type ForkSource = { model: string | null, permission_mode: string | null, root_path: string }
/** A New Chat that goes on from `from`'s transcript line `at` (null: from nothing), with your messages before `before`. */
function openFork(from: string, s: ForkSource, prev: Driven | undefined, at: string | null, before: number, rawKind: string, title: string | null): string {
  const db = useDb()
  const id = randomUUID()
  const model = prev?.model ?? keptChoice(from).model
  const mode = prev?.mode ?? ((DESK_MODES as readonly string[]).includes(s.permission_mode ?? '') ? s.permission_mode! : 'default')
  if (at) forks.set(id, { from, at })
  spawnDesk(id, s.root_path, model, prev?.effort ?? keptChoice(from).effort, prev?.ultracode ?? keptChoice(from).ultracode, mode, false)
  applyEvent({ runtime: 'claude-code', kind: 'session.started', rawKind, ts: Date.now(), sessionId: id, agentId: null, cwd: s.root_path, source: 'Desk', model, permissionMode: mode, raw: {} })
  // The conversation view takes your lines from `messages`: the kept ones come along.
  db.prepare('INSERT INTO messages (session_id, ts, role, via, text, attachments) SELECT ?, ts, role, via, text, attachments FROM messages WHERE session_id = ? AND ts < ?').run(id, from, before)
  if (title) db.prepare('UPDATE sessions SET title = ? WHERE id = ? AND title IS NULL').run(title, id)
  return id
}

/** Fork any session (also one open elsewhere: its transcript is only read) at one of Claude's replies: a New Chat that
 *  knows the conversation up to and including transcript line `atIn`. The session itself goes on unchanged. */
export function forkDesk(sessionId: string, atIn: unknown): string {
  const at = String(atIn ?? '')
  if (!ID_RE.test(sessionId) || !ID_RE.test(at)) throw createError({ statusCode: 400, statusMessage: 'Pick a reply to fork from' })
  const s = useDb().prepare('SELECT s.runtime, s.title, s.model, s.permission_mode, s.transcript_path, COALESCE(s.cwd, p.root_path) AS root_path FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?')
    .get(sessionId) as ForkSource & { runtime: string, title: string | null, transcript_path: string | null } | undefined
  if (!s || s.runtime !== 'claude-code') throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  const reply = readTranscriptChat(s.transcript_path).find(e => e.kind === 'assistant' && e.key.startsWith(`${at}:`))
  if (!reply) throw createError({ statusCode: 404, statusMessage: 'That reply is not in the transcript' })
  if (!existsSync(s.root_path)) throw createError({ statusCode: 400, statusMessage: `Folder not found: ${s.root_path}` })
  const id = openFork(sessionId, s, driven.get(sessionId), at, reply.ts, 'desk.fork', s.title ? `${s.title.slice(0, 110)} (fork)` : null)
  publishSession(id)
  return id
}

/** New Chats whose Claude Code is running, whatever their status: they stay on the board. */
export const runningDesks = () => [...driven.values()].filter(d => !d.exited && !d.closing).map(d => d.id)

function closeIfAlive(id: string) {
  const d = driven.get(id)
  if (d && !d.exited && !d.closing) closeDesk(id)
}

/** A running chat's MCP servers, after an optional action. Turning a server on or off is saved by Claude Code for the
 *  chat's folder (like /mcp), so later sessions there get it too. */
export async function deskMcp(sessionId: string, action?: { name?: unknown, op?: unknown }): Promise<McpServerInfo[]> {
  const d = alive(sessionId)
  if (action) {
    const name = String(action.name ?? '')
    if (!name || name.length > 200) throw createError({ statusCode: 400, statusMessage: 'Give a server name' })
    if (action.op === 'on' || action.op === 'off') await ask(d, { subtype: 'mcp_toggle', serverName: name, enabled: action.op === 'on' })
    else if (action.op === 'reconnect') await ask(d, { subtype: 'mcp_reconnect', serverName: name }, 60_000)
    else throw createError({ statusCode: 400, statusMessage: 'op must be on, off or reconnect' })
  }
  const list = toMcpServers((await ask(d, { subtype: 'mcp_status' })).mcpServers)
  const chrome = list.some(m => m.name === 'claude-in-chrome' && m.status === 'connected')
  if (chrome !== d.chrome) { d.chrome = chrome; publishSession(sessionId) }
  return list
}

/** Stop one background subagent of a running chat (control `stop_task`; its task id is the agent id), not the turn. */
export async function stopDeskTask(sessionId: string, taskIdIn: unknown) {
  const d = alive(sessionId)
  const taskId = String(taskIdIn ?? '')
  if (!/^[\w-]{1,100}$/.test(taskId)) throw createError({ statusCode: 400, statusMessage: 'Bad task id' })
  await ask(d, { subtype: 'stop_task', task_id: taskId })
  if (markAgentStopped(sessionId, taskId, Date.now())) publishSession(sessionId)
}

/** The "/" picker of a running chat: what its own Claude Code listed, or null when it has not answered yet. */
// Commands Crewdeck runs itself in a New Chat (the reply box turns them into a control request, not a message):
// headless Claude Code does not list them, as they are interactive-only there.
const OWN_COMMANDS: CommandInfo[] = [
  { name: 'remote-control', description: 'Continue this chat in the Claude app and on claude.ai (Remote Control; also /rc)', kind: 'command' },
  { name: 'resume', description: "Switch this chat to an earlier session of the folder (any source: terminal, IDE, New Chat)", argumentHint: '[search]', kind: 'command' },
]
// Commands whose headless output is only a summary: the reply box shows Crewdeck's own view instead.
const OWN_DESCRIPTIONS: Record<string, string> = { mcp: 'MCP servers of this chat: status, on/off, reconnect', clear: 'Start over with an empty context; Crewdeck follows the chat to its new session' }
export function deskCommands(sessionId: string): CommandInfo[] | null {
  const d = driven.get(sessionId)
  if (!d || d.exited || !d.commands) return null
  return [...d.commands.map(c => OWN_DESCRIPTIONS[c.name] ? { ...c, description: OWN_DESCRIPTIONS[c.name]! } : c),
    ...OWN_COMMANDS.filter(c => !d.commands!.some(x => x.name === c.name))]
}

/** A folder given by the browser: must exist on this machine (no network path; codePath checks). */
export function folderArg(cwdIn: unknown): string {
  const cwd = codePath(cwdIn)
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) throw createError({ statusCode: 400, statusMessage: `Folder not found: ${cwd}` })
  return cwd
}

type Send = (id: string, request: Record<string, unknown>) => void
/** A short Claude Code start in `cwd` for control requests only (no model call). Hooks are off for it (disableAllHooks), so
 *  it never shows on the board. `start` sends the first requests; `onResponse` reads each answer and calls `finish` when
 *  it has what it needs. After `ms`, or if Claude Code exits, it resolves with `partial()`. */
export function probeClaude<T>(cwd: string, ms: number, partial: () => T, start: (send: Send) => void, onResponse: (r: any, send: Send, finish: (v: T) => void) => void): Promise<T> {
  // Not in the temp folder: where accounts share it, another one could put its own settings (and hooks) there.
  const settings = join(dataDir(), 'probe-settings.json')
  writeFileSync(settings, '{"disableAllHooks":true}')
  return new Promise<T>((resolve) => {
    const child = spawnClaude(['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--settings', settings, ...(chromeByDefault() ? ['--chrome'] : [])],
      { cwd, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    child.on('error', () => { d.exited = true; finish(partial()) })
    child.stdin!.on('error', () => {})
    const d = { child, exited: false } as Driven
    let finished = false
    const finish = (r: T) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      resolve(r)
      child.stdin?.end()
      setTimeout(() => kill(d), 500)
    }
    const timer = setTimeout(() => finish(partial()), ms)
    const send: Send = (id, request) => { if (!finished) child.stdin!.write(`${JSON.stringify({ type: 'control_request', request_id: id, request })}\n`) }
    let buf = ''
    child.stdout!.on('data', (chunk) => {
      buf += chunk
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        try {
          const m = JSON.parse(line)
          if (m.type === 'control_response' && m.response) onResponse(m.response, send, finish)
        } catch {}
      }
    })
    child.on('exit', () => { d.exited = true; finish(partial()) })
    start(send)
  })
}

// New Chat's "/" picker, before any chat runs: a probe asked only `initialize` and `get_settings` (~3 s). Kept 10 minutes.
const probes = new Map<string, { at: number, list: Promise<CommandInfo[]> }>()
export function probeCommands(cwdIn: unknown): Promise<CommandInfo[]> {
  const cwd = folderArg(cwdIn)
  const key = folderKey(cwd)
  const hit = probes.get(key)
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.list
  let cmds: CommandInfo[] = []
  const list = probeClaude(cwd, 20_000, () => cmds,
    (send) => {
      send('probe', { subtype: 'initialize' })
      send('settings', { subtype: 'get_settings' })
    },
    (r, _send, finish) => {
      if (r.request_id === 'probe') {
        keepModels(r.response?.models)
        cmds = toCommands(r.response?.commands)
      } else if (r.request_id === 'settings') {
        if (r.subtype === 'success') keepSettings(r.response)
        finish(cmds)
      }
    })
  probes.set(key, { at: Date.now(), list })
  list.then(r => { if (!r.length) probes.delete(key) })
  return list
}

export function closeDesk(sessionId: string) {
  const waiting = driven.get(sessionId)
  if (waiting?.retryTimer) {
    clearTimeout(waiting.retryTimer)
    waiting.retryTimer = undefined
    failStart(waiting, 'closed while waiting to retry')
    waiting.error = null
    return publishSession(sessionId)
  }
  const d = alive(sessionId)
  d.closing = true
  d.child.stdin?.end()
  setTimeout(() => kill(d), 3000)
}

/** Server shutdown: Claude processes started here end with it; on the chat host they keep running. */
export function shutdownDesk() {
  if (usesHost()) return
  for (const d of driven.values()) kill(d)
}
