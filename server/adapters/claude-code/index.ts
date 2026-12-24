// Claude Code adapter: maps Claude Code hook payloads to NormalisedEvents.
// Hook reference: https://code.claude.com/docs/en/hooks
import type { NormalisedEvent, NormalisedTool, RuntimeAdapter, EventKind } from '../types'
import type { Attachment, TaskItem } from '#shared/types'
import { attachmentKind } from '#shared/types'
import { readTranscriptSkills, readTranscriptUsage } from './transcript'
import { readTranscriptChat, readTranscriptImage } from './chat'

type Raw = Record<string, any>

const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])
// Paths of the gallery's kinds (shared/types.ts previewKind) in shell text: quoted ones may hold spaces, bare ones not.
const GALLERY_EXT = 'html?|svg|png|jpe?g|gif|webp|avif|bmp|mp4|webm|mov|m4v|md|mdx|pdf|docx?|xlsx?|pptx?|odt|ods|odp|csv|rtf|glb|gltf|blend|fbx'
const QUOTED_FILE = new RegExp(`["'\`]([^"'\`\\n]{1,300}?\\.(?:${GALLERY_EXT}))["'\`]`, 'gi')
const BARE_FILE = new RegExp(`(?:^|[\\s=(>])((?:[A-Za-z]:)?[^\\s"'\`<>|*?;,()=]{0,300}?\\.(?:${GALLERY_EXT}))(?=$|[\\s"'\`)<>|;,:])`, 'gim')
function mentionedFiles(text: string): string[] {
  const out = new Set<string>()
  for (const re of [QUOTED_FILE, BARE_FILE]) {
    for (const m of text.matchAll(re)) {
      const p = m[1]!.trim()
      if (p && !/^[a-z]+:\/\//i.test(p)) out.add(p)
      if (out.size >= 30) return [...out]
    }
  }
  return [...out]
}
/** Claude Desktop's plan checklist: `{items: [{content, status}]}` sets it, `{advance: true}` moves to the
 *  next step, `{done: [3, 4], start: 5}` names them (from 1). */
export const PLAN_TOOL = 'mcp__ccd_turn__update_plan'
const SPAWN_TOOLS = new Set(['Agent', 'Task'])

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length ? v : null
}

export function summariseToolInput(name: string, input: Raw | undefined): string | null {
  if (!input || typeof input !== 'object') return null
  switch (name) {
    case 'Bash':
    case 'PowerShell':
      return str(input.command) ?? str(input.description)
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
      return str(input.file_path)
    case 'NotebookEdit':
      return str(input.notebook_path) ?? str(input.file_path)
    case 'Glob':
      return str(input.pattern)
    case 'Grep':
      return [input.pattern, input.path].filter(Boolean).join('  in  ') || null
    case 'WebFetch':
      return str(input.url)
    case 'WebSearch':
      return str(input.query)
    case 'Agent':
    case 'Task':
      return [input.subagent_type, input.description].filter(Boolean).join(': ') || null
    case 'AskUserQuestion':
      return Array.isArray(input.questions) ? str(input.questions[0]?.question) : null
    case 'TodoWrite':
      return Array.isArray(input.todos) ? `${input.todos.length} items` : null
    case PLAN_TOOL:
      return Array.isArray(input.items) ? `${input.items.length} steps` : input.advance || input.start || input.done ? 'next step' : null
    case 'mcp__ccd_turn__wrap_up': // Claude Desktop's card; the other is Crewdeck's own (scripts/nextStepMcp.mjs)
    case 'mcp__observer__next_step':
      return str(input.ask) ?? str(input.recap)
    case 'TaskCreate':
      return str(input.subject) ?? str(input.title)
    case 'TaskUpdate':
      return [input.taskId ?? input.task_id, input.status].filter(Boolean).join(' → ') || null
    default: {
      const first = Object.values(input).find(v => typeof v === 'string')
      return typeof first === 'string' ? first : JSON.stringify(input).slice(0, 200)
    }
  }
}

function todoStatus(s: unknown): TaskItem['status'] {
  return s === 'completed' ? 'completed' : s === 'in_progress' ? 'in_progress' : 'pending'
}

function toolFrom(raw: Raw): NormalisedTool {
  const name = String(raw.tool_name ?? 'unknown')
  const input = (raw.tool_input ?? {}) as Raw
  const tool: NormalisedTool = {
    id: str(raw.tool_use_id),
    name,
    summary: summariseToolInput(name, input),
    input,
    durationMs: typeof raw.duration_ms === 'number' ? raw.duration_ms : null,
    error: str(raw.error),
    interrupted: raw.is_interrupt === true
  }
  if (SPAWN_TOOLS.has(name)) {
    tool.spawn = { type: String(input.subagent_type ?? 'general-purpose'), description: str(input.description) }
    const resp = raw.tool_response as Raw | undefined
    if (resp && typeof resp === 'object' && str(resp.agentId)) {
      tool.spawn.agentId = resp.agentId
      tool.spawn.finished = resp.status !== 'async_launched'
    }
  }
  // TaskStop on a background subagent: task_id is its agent id, and Claude Code fires no SubagentStop for it.
  // (A task_id of a background shell matches no agent and changes nothing.)
  if (name === 'TaskStop' && raw.tool_response) tool.stopAgentId = str(input.task_id)
  // Left running in the background: Bash/PowerShell answer with backgroundTaskId, Monitor with taskId.
  const res = raw.tool_response as Raw | undefined
  if (res && typeof res === 'object') {
    const ts = typeof (raw._observer as Raw | undefined)?.ts === 'number' ? (raw._observer as Raw).ts as number : Date.now()
    if ((name === 'Bash' || name === 'PowerShell') && typeof res.backgroundTaskId === 'string') {
      tool.bgTask = { id: res.backgroundTaskId, kind: 'shell', label: trimLabel(input.description ?? input.command), expiresAt: null }
    } else if (name === 'Monitor' && typeof res.taskId === 'string') {
      const ms = Number(res.timeoutMs)
      tool.bgTask = { id: res.taskId, kind: 'monitor', label: trimLabel(input.description ?? input.command), expiresAt: res.persistent !== true && ms > 0 ? ts + ms : null }
    }
  }
  if (FILE_TOOLS.has(name)) tool.filePath = str(input.file_path) ?? str(input.notebook_path)
  if (SHELL_TOOLS.has(name) && raw.tool_response && typeof raw.tool_response === 'object') {
    const resp = raw.tool_response as Raw
    const found = mentionedFiles(`${str(input.command) ?? ''}\n${(str(resp.stdout) ?? '').slice(0, 20_000)}`)
    if (found.length) tool.mentionedFiles = found
  }
  const list = name === 'TodoWrite' ? input.todos : name === PLAN_TOOL ? input.items : null
  if (name === PLAN_TOOL && !list) {
    tool.taskSteps = { advance: input.advance === true, done: Array.isArray(input.done) ? input.done.map(String) : [], ...(input.start != null ? { start: String(input.start) } : {}) }
  }
  if (Array.isArray(list)) {
    tool.tasks = list.map((t: Raw, i: number) => ({
      id: String(t.id ?? i + 1),
      title: String(t.content ?? t.subject ?? `Task ${i + 1}`),
      activeForm: str(t.activeForm),
      status: todoStatus(t.status)
    }))
  }
  if (name === 'TaskUpdate') {
    const id = input.taskId ?? input.task_id ?? input.id
    if (id != null) {
      tool.taskUpdate = {
        id: String(id),
        ...(input.status ? { status: todoStatus(input.status) } : {}),
        ...(str(input.subject) ? { title: input.subject } : {}),
        ...(str(input.activeForm) ? { activeForm: input.activeForm } : {})
      }
    }
  }
  return tool
}

/** Claude Code delivers background-task results and agent messages through UserPromptSubmit.
 *  Returns a readable one-line summary for those, or null for a prompt the user typed. */
const trimLabel = (v: unknown) => String(v ?? 'background task').replace(/\s+/g, ' ').trim().slice(0, 120)

/** A <task-notification> that ends its task: a final <status>, or a Monitor's "expired" event. Its task id, else null. */
export function endedTask(prompt: string): string | null {
  const p = prompt.trimStart()
  if (!p.startsWith('<task-notification>')) return null
  const id = p.match(/<task-id>([^<]+)<\/task-id>/)?.[1]?.trim()
  const ended = /<status>\s*(completed|failed|killed|stopped|cancelled|error)\s*<\/status>/i.test(p) || /<event>\s*\[Monitor (expired|stopped|ended)/i.test(p)
  return id && ended ? id : null
}

export function automatedPrompt(prompt: string): string | null {
  const p = prompt.trimStart()
  const tag = (name: string) => p.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim()
  if (p.startsWith('<task-notification>')) {
    const summary = tag('summary')
    const status = tag('status')
    return `Background task ${status ?? 'update'}${summary ? `: ${summary}` : ''}`
  }
  if (p.startsWith('<agent-message')) {
    const from = p.match(/from="([^"]+)"/)?.[1]
    return `Message from agent${from ? ` ${from}` : ''}`
  }
  return null
}

/** Blocks the host adds to the prompt (e.g. the IDE's Claude in Chrome instructions), not typed by the user. */
export function stripInjected(prompt: string): string {
  return prompt.replace(/<(browser_instruction|system-reminder|ide_opened_file|ide_selection)\b[^>]*>[\s\S]*?<\/\1>/g, '')
    // Our own note for a skill named mid-message (skillMentions below).
    .replace(/\n*\(\/[\w:.-]+ above is the "[\w:.-]+" skill: call the Skill tool with skill "[\w:.-]+" for that part\.\)/g, '').trim()
}

const LABEL = { image: 'Image', video: 'Video', audio: 'Audio', pdf: 'PDF', file: 'File' } as const
/** Files attached in Claude Code arrive as `@"…\.claude\uploads\<folder>\<name>"`: the text keeps "[Video]" and the
 *  file becomes an attachment the dashboard can show (served read-only from the uploads folder). */
export function extractAttachments(prompt: string): { text: string, attachments: Attachment[] } {
  // Files sent from a New Chat box: their path list becomes attachments too.
  const sent = splitSentFiles(prompt)
  const attachments: Attachment[] = [...sent.attachments]
  const text = sent.text.replace(/@(?:"([^"]*[\\/]uploads[\\/][^"]*)"|(\S*[\\/]uploads[\\/]\S+))/g, (_m, quoted, bare) => {
    const path = String(quoted ?? bare)
    const kind = attachmentKind(path)
    const rel = path.split(/[\\/]uploads[\\/]/).pop()!.split(/[\\/]/)
    if (rel.length === 2) attachments.push({ ref: `uploads/${rel[0]}/${rel[1]}`, name: rel[1]!, kind })
    return `[${LABEL[kind]}]`
  })
  return { text, attachments }
}

const KIND: Record<string, EventKind> = {
  SessionStart: 'session.started',
  SessionEnd: 'session.ended',
  UserPromptSubmit: 'prompt.submitted',
  PreToolUse: 'tool.started',
  PostToolUse: 'tool.finished',
  PostToolUseFailure: 'tool.failed',
  PermissionRequest: 'approval.requested',
  Notification: 'notice',
  SubagentStart: 'agent.spawned',
  SubagentStop: 'agent.finished',
  TaskCreated: 'task.created',
  TaskCompleted: 'task.completed',
  Stop: 'turn.finished',
  StopFailure: 'turn.failed',
  PreCompact: 'compact'
}

export const claudeCode: RuntimeAdapter = {
  id: 'claude-code',
  displayName: 'Claude Code',
  capabilities: {
    subagents: true,
    taskList: true,
    tokenUsage: 'delayed',
    approvals: 'observe',
    stop: false
  },

  ingest(raw: Raw): NormalisedEvent | null {
    const sessionId = str(raw.session_id)
    const rawKind = str(raw.hook_event_name)
    if (!sessionId || !rawKind) return null
    const meta = (raw._observer ?? {}) as Raw
    const kind = KIND[rawKind] ?? 'other'
    const ev: NormalisedEvent = {
      runtime: 'claude-code',
      kind,
      rawKind,
      ts: typeof meta.ts === 'number' ? meta.ts : Date.now(),
      sessionId,
      agentId: str(raw.agent_id),
      agentType: typeof raw.agent_type === 'string' ? raw.agent_type : null,
      cwd: str(raw.cwd),
      transcriptPath: str(raw.transcript_path),
      permissionMode: str(raw.permission_mode),
      model: str(raw.model),
      source: str(meta.source),
      raw
    }
    switch (rawKind) {
      case 'SessionStart':
        ev.reason = str(raw.source)
        break
      case 'UserPromptSubmit': {
        ev.prompt = str(raw.prompt)
        const auto = ev.prompt ? automatedPrompt(ev.prompt) : null
        if (auto) {
          ev.bgTaskEnded = endedTask(ev.prompt!)
          ev.prompt = auto
          ev.automated = true
        } else if (ev.prompt) {
          const { text, attachments } = extractAttachments(stripInjected(ev.prompt))
          ev.prompt = text
          if (attachments.length) ev.attachments = attachments
        }
        break
      }
      case 'PreToolUse':
      case 'PostToolUse':
      case 'PostToolUseFailure':
      case 'PermissionRequest':
        ev.tool = toolFrom(raw)
        // Installed with --stop: this PreToolUse hook waits for the ingest reply, which can say stop.
        if (rawKind === 'PreToolUse') ev.stoppable = meta.gate === true
        // Hook v11+ prints the Pause instruction as PreToolUse additionalContext.
        ev.pausable = ev.stoppable === true && Number(meta.v) >= 11
        // Hooks before v3 can't return AskUserQuestion answers: leave those questions to Claude Code.
        if (rawKind === 'PermissionRequest' && (raw.tool_name !== 'AskUserQuestion' || Number(meta.v) >= 3)) ev.decisionId = str(meta.decisionId)
        break
      case 'Notification':
        ev.message = str(raw.message)
        ev.notificationType = str(raw.notification_type)
        break
      case 'SubagentStop':
        ev.message = str(raw.last_assistant_message)
        ev.agentTranscriptPath = str(raw.agent_transcript_path)
        break
      case 'TaskCreated':
      case 'TaskCompleted':
        ev.task = { id: String(raw.task_id ?? ''), title: String(raw.task_subject ?? 'Task'), description: str(raw.task_description) }
        break
      case 'Stop':
        ev.message = str(raw.last_assistant_message)
        break
      case 'StopFailure':
        ev.error = [raw.error, raw.error_details].filter(Boolean).join(': ') || 'unknown'
        ev.message = str(raw.last_assistant_message)
        break
      case 'SessionEnd':
        ev.reason = str(raw.reason)
        break
      case 'PreCompact':
        ev.reason = str(raw.trigger)
        break
    }
    return ev
  },

  readUsage: readTranscriptUsage,
  readSkills: readTranscriptSkills,
  readChat: readTranscriptChat,
  readChatImage: readTranscriptImage,
  // The reply arrives as a hook message, so Claude Code does not parse "/name": ask Claude to call its Skill tool.
  skillPrompt: (name, args) => `Run the /${name} skill: call the Skill tool with skill "${name}"${args ? ` and args ${JSON.stringify(args)}` : ''}. The user picked it in Crewdeck, where slash commands can't run directly.`,
  skillMentions: names => names.map(n => `(/${n} above is the "${n}" skill: call the Skill tool with skill "${n}" for that part.)`).join('\n')
}
