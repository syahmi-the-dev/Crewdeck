// The adapter boundary: Claude Code's raw hook payloads become NormalisedEvents here.
// Everything after this point works on NormalisedEvents only.
import type { Attachment, ChatEntry, TaskItem } from '#shared/types'

export type EventKind =
  | 'session.started'
  | 'session.ended'
  | 'prompt.submitted'
  | 'tool.started'
  | 'tool.finished'
  | 'tool.failed'
  | 'approval.requested'
  | 'notice'
  | 'agent.spawned'
  | 'agent.finished'
  | 'task.created'
  | 'task.completed'
  | 'turn.finished'
  | 'turn.failed'
  | 'compact'
  | 'other'

export interface NormalisedTool {
  id: string | null
  name: string
  summary: string | null
  input: unknown
  durationMs?: number | null
  error?: string | null
  interrupted?: boolean
  /** Set when this tool call spawns a subagent. On the finished call: the spawned agent's id, and
   *  whether it already ran to the end (foreground) rather than being launched in the background. */
  spawn?: { type: string, description: string | null, agentId?: string | null, finished?: boolean } | null
  /** Set on the finished call when the tool stopped a running subagent: that agent's id. No agent.finished follows.
   *  (TaskStop: the same id may be a background shell or Monitor task instead; the reducer ends that too.) */
  stopAgentId?: string | null
  /** Set on the finished call when it left a task running in the background (Bash/PowerShell run_in_background or
   *  moved there after its timeout; Monitor): Claude Code wakes the session with a <task-notification> when it ends. */
  bgTask?: { id: string, kind: 'shell' | 'monitor', label: string, expiresAt: number | null } | null
  /** Set when the tool changed a file. */
  filePath?: string | null
  /** Shell tools (Bash, PowerShell): previewable file paths named in the command or its output, as written (relative
   *  ones from the event's cwd). The reducer keeps those changed during the call: files a script made. */
  mentionedFiles?: string[] | null
  /** Full task list replacement (e.g. TodoWrite). */
  tasks?: TaskItem[] | null
  /** Claude Desktop's plan moves on: `advance` = the current task is done and the next one starts; or the tasks with
   *  these ids are `done`, and `start` is worked on now. */
  taskSteps?: { advance?: boolean, done?: string[], start?: string } | null
  /** Single task update (e.g. TaskUpdate). */
  taskUpdate?: Partial<TaskItem> & { id: string } | null
}

export interface NormalisedEvent {
  runtime: string
  kind: EventKind
  /** Original event name from the runtime, e.g. "PreToolUse". */
  rawKind: string
  ts: number
  sessionId: string
  agentId: string | null
  agentType?: string | null
  cwd?: string | null
  transcriptPath?: string | null
  agentTranscriptPath?: string | null
  permissionMode?: string | null
  model?: string | null
  source?: string | null
  tool?: NormalisedTool | null
  prompt?: string | null
  /** The prompt was delivered by the runtime (e.g. a background task finished), not typed by the user. */
  automated?: boolean
  /** A <task-notification> saying this background task ended (completed, failed, killed, or a Monitor expired). */
  bgTaskEnded?: string | null
  /** The runtime waits for the server's answer at this tool call, so a Stop from the dashboard can end the turn here. */
  stoppable?: boolean
  /** That hook can also hand the agent a Pause instruction with the tool call (which still runs). */
  pausable?: boolean
  /** Files attached to the prompt (shown in the conversation). */
  attachments?: Attachment[]
  message?: string | null
  notificationType?: string | null
  reason?: string | null
  error?: string | null
  task?: { id: string, title: string, description?: string | null } | null
  /** The runtime's own short title for the session, when the event carries one. */
  title?: string | null
  /** approval.requested from a hook that waits for a dashboard decision: its request id. */
  decisionId?: string | null
  /** approval.requested reported by Crewdeck's driver (server/utils/desk.ts): answered over stdio. */
  desk?: boolean
  raw: Record<string, unknown>
}

/** A session the runtime says is open now. */
export interface OpenSession {
  runtime: string
  sessionId: string
  cwd: string
  /** In a turn; false: it waits for the user. */
  working: boolean
  startedAt: number
  lastActivityAt: number
  transcriptPath: string | null
}

export interface UsageRecord {
  messageId: string
  agentId: string | null
  ts: number
  model: string | null
  effort: string | null
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** Part of cacheWrite that went to the 1-hour cache, when the runtime reports it. */
  cacheWrite1h?: number
}

export interface UsageTarget {
  sessionId: string
  /** null = the main session agent. */
  agentId: string | null
  /** The agent's own transcript, when known. */
  transcriptPath: string | null
  /** The session's main transcript. */
  sessionTranscriptPath: string | null
}

export interface RuntimeAdapter {
  id: string
  displayName: string
  capabilities: {
    subagents: boolean
    taskList: boolean
    tokenUsage: 'live' | 'delayed' | 'none'
    approvals: 'observe' | 'control' | 'none'
    stop: boolean
  }
  /** Turn one raw payload into a normalised event, or null to ignore it. */
  ingest(raw: Record<string, unknown>): NormalisedEvent | null
  /** Read new token usage records for a session or subagent, if the runtime records them.
   *  `title` = the runtime's own short session title, when the new lines carry one; `customTitle` = a title the user
   *  chose (Claude Code's /rename), which wins over later generated ones. */
  readUsage?(target: UsageTarget): { records: UsageRecord[], title?: string | null, customTitle?: string | null }
  /** Skills (slash commands) the session can use, for the reply box's "/" picker. */
  readSkills?(transcriptPath: string | null): { name: string, description: string }[]
  /** Claude's side of the conversation (thinking, text, tool calls; built-in commands typed), oldest first, read on demand. */
  readChat?(transcriptPath: string | null): ChatEntry[]
  /** The `n`th picture in a tool call's result (ChatToolResult.images), read from the transcript on demand. */
  readChatImage?(transcriptPath: string | null, toolId: string, n: number): { type: string, data: Buffer } | null
  /** A dashboard reply can't run a slash command: word "/name args" so the agent runs the skill itself. */
  skillPrompt?(name: string, args: string): string
  /** Skills named mid-message ("… then /name …"), which no runtime runs from there: a note asking the agent to use them. */
  skillMentions?(names: string[]): string
}
