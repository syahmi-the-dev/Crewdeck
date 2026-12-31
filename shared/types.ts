// Shared types used by both the server (Nitro) and the pages (Vue).

export type SessionStatus =
  | 'thinking'
  | 'running_tool'
  | 'waiting_subagent'
  | 'needs_approval'
  | 'your_turn'
  | 'failed'
  | 'unresponsive'
  | 'idle'
  | 'ended'

export type AgentStatus = 'working' | 'needs_approval' | 'completed' | 'failed' | 'stopped'

export const ATTENTION_STATUSES: SessionStatus[] = ['needs_approval', 'failed', 'unresponsive', 'your_turn']
/** `source` of a session that a New Chat started itself with `claude -p` in its shell: recorded, but kept off the live views. */
export const NESTED = 'Nested'
export const WORKING_STATUSES: SessionStatus[] = ['thinking', 'running_tool', 'waiting_subagent']
/** The attention queue: these wait for the user. */
export const NEEDS_YOU: SessionStatus[] = ['needs_approval', 'your_turn', 'failed', 'unresponsive']
export const LIVE_STATUSES: SessionStatus[] = [...WORKING_STATUSES, ...NEEDS_YOU]

export interface TokenTotals {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** ISO time the totals were last read from the transcript. */
  asOf: number | null
}

export interface TaskItem {
  id: string
  title: string
  activeForm: string | null
  status: 'pending' | 'in_progress' | 'completed'
}

export interface AgentView {
  id: string
  sessionId: string
  parentId: string | null
  isMain: boolean
  type: string
  description: string | null
  status: AgentStatus
  currentTool: string | null
  startedAt: number
  endedAt: number | null
  finalMessage: string | null
  tokens: TokenTotals
  toolCalls: number
  /** Newest model and reasoning effort seen in this agent's transcript (null until it is read). */
  model: string | null
  effort: string | null
}

export interface SessionView {
  id: string
  runtime: string
  projectId: string
  projectName: string
  projectPath: string
  /** Tasks the session left running in the background (shell, Monitor): it wakes when one ends. Newest first. */
  backgroundTasks: { id: string, kind: 'shell' | 'monitor', label: string, startedAt: number }[]
  /** Colour of the project's name badge, '#rrggbb' (chosen on Projects, else the palette file); null = neutral. */
  projectColor: string | null
  /** The session's own folder (a scratch folder or worktree inside the project; else the project's). */
  cwd: string
  source: string
  model: string | null
  permissionMode: string | null
  status: SessionStatus
  statusSince: number
  statusDetail: string | null
  /** The runtime's own short session title (Claude Code: the ai-title in the transcript). */
  title: string | null
  currentTask: string | null
  taskProgress: { done: number, total: number } | null
  lastPrompt: string | null
  lastMessage: string | null
  openTool: string | null
  openToolSince: number | null
  startedAt: number
  lastEventAt: number
  endedAt: number | null
  endReason: string | null
  failureReason: string | null
  tokens: TokenTotals
  toolCalls: number
  toolFailures: number
  waitingMs: number
  /** The oldest open approval. `until` is set while its hook waits for a browser decision
   *  (Settings → Approve from the browser); otherwise it can only be answered in Claude Code. */
  openApproval: OpenApproval | null
  /** Settings → Reply from the browser. `now`: the turn is over and its Stop hook waits until `until`.
   *  `queue`: Claude is working; a reply waits for the turn to end. `queued`: a reply not yet picked up. */
  reply: { mode: 'now' | 'queue' | null, until: number | null, queued: string | null, files: Attachment[] } | null
  /** Set when Crewdeck started this chat (New Chat) and drives it: real user turns, approvals over stdio,
   *  instant interrupt, model / effort / permission-mode switches. `alive` = its Claude Code process still runs.
   *  `live`: the block Claude is streaming right now (thinking summary, text, or a tool being prepared);
   *  `seq` grows with each finished message, so the panel reloads the conversation from the transcript. */
  /** How full the main agent's context window is. `exact`: Claude Code's own count (New Chat); else the last reply's
   *  input tokens from the transcript. `compactAt`: where auto-compact starts (null = off); `asOf` = when measured. */
  context: ContextUsage | null
  desk: { alive: boolean, model: string | null, effort: string | null, ultracode?: boolean, ultraAvailable?: boolean, mode: string, error: string | null, live: DeskLive | null, seq: number, btw: DeskBtw[], queued?: DeskQueued[], remote?: string | null, remoteLost?: 'dropped' | 'elsewhere' | 'policy' | null, chrome?: boolean, movedTo?: string | null } | null
  /** Stop from the dashboard (hooks/install.mjs --stop): `available` while tool calls wait for the hook's answer,
   *  `requested` once pressed (the next tool call ends the turn). */
  stop: 'available' | 'requested' | null
  /** Pause from the dashboard (hook v11+, installed with --stop): each agent is told to wrap up with its next tool
   *  call. `requested`: pressed, the main agent has not been told yet (can be undone); `told`: it has. */
  pause: 'available' | 'requested' | 'told' | null
  agents: AgentView[]
}

/** `parts`: what fills it, as Claude Code's /context lists it (a running New Chat only); `count` = files, tools or skills in it. */
export interface ContextUsage { used: number, max: number, compactAt: number | null, exact: boolean, asOf: number, parts?: ContextPart[] }
export interface ContextPart { id: string, name: string, tokens: number, kind: 'used' | 'deferred' | 'buffer' | 'free', count?: number }

/** A message sent to a New Chat that Claude has not taken in yet. `waits`: Claude has it and is busy (one long command,
 *  for example); false = on its way. */
export interface DeskQueued { key: string, ts: number, text: string, attachments: Attachment[], waits: boolean }

/** A model in the pickers (`/api/desk/models`). `id`: the full model name; `effort`: what it runs at when none is
 *  chosen; `efforts`: the levels it takes (none: it has no effort setting); `older`: listed under "More models";
 *  `ultracode`: Claude Code offers its Ultracode switch with it. */
export interface DeskModel { value: string, id: string, label: string, effort: string | null, efforts: string[], older: boolean, ultracode: boolean }

/** A /btw side question to a New Chat (Claude Code's `side_question`): answered from the chat's context without
 *  interrupting the turn, and not saved in the transcript. Kept in memory only; `response` null while it runs. */
export interface DeskBtw { id: string, question: string, response: string | null, error: string | null, ts: number }

export interface DeskLive { kind: 'thinking' | 'text' | 'tool', text: string }

/** A slash command or skill the session can run ("/" picker). `kind` is set when Claude Code listed it itself. */
export interface CommandInfo { name: string, description: string, argumentHint?: string, kind?: 'command' | 'skill' }

/** One MCP server as Claude Code's `mcp_status` reports it. `target` is the masked command line or URL. */
export interface McpServerInfo { name: string, status: string, scope: string | null, transport: string | null, tools: number | null, target: string | null, error: string | null }
/** Settings → Claude Code: what Claude Code loads in a folder (read-only). */
export interface ClaudeInventory {
  cwd: string
  asOf: number
  version: string | null
  plugins: { id: string, name: string, summary: string, version: string | null, scope: string | null, enabled: boolean, builtin: boolean, category: string | null }[]
  /** `file`: the SKILL.md / agent .md when it is the user's or the folder's own (null for plugins and built-ins). */
  skills: { name: string, description: string, source: string | null, file: string | null }[]
  agents: { name: string, description: string, model: string | null, file: string | null }[]
  mcp: McpServerInfo[]
  hooks: { event: string, matcher: string | null, command: string, scope: 'user' | 'project' | 'local', file: string, observer: boolean }[]
  /** From the same settings files (later scope wins for `defaultMode`, as in Claude Code). Read-only. */
  permissions: {
    rules: { kind: 'allow' | 'ask' | 'deny', rule: string, scope: 'user' | 'project' | 'local', file: string }[]
    defaultMode: { mode: string, scope: 'user' | 'project' | 'local', file: string }[]
    directories: { path: string, scope: 'user' | 'project' | 'local', file: string }[]
  }
  outputStyles: string[]
  /** What could not be read (e.g. the plugin list), shown as a note. */
  errors: string[]
}

/** Settings → Claude Code → Skill usage. `tokens` is an estimate: characters of the skill's listing line ÷ 4. */
export interface SkillUsage { name: string, description: string, loaded: boolean, uses: number, lastUsed: number | null, tokens: number }
export interface SkillUsageReport { days: number, asOf: number, sessionsRead: number, skills: SkillUsage[], unusedCount: number, unusedTokens: number, loadedTokens: number }

/** One line of the session panel's conversation, oldest first. User lines come from the `messages` table
 *  (hooks); Claude's thinking, text and tool calls from the transcript, read on demand and never stored. */
export type ChatEntry =
  | { kind: 'user', key: string, ts: number, text: string, via: 'ide' | 'observer' | null, attachments: Attachment[] }
  | { kind: 'assistant', key: string, ts: number, text: string }
  /** `text` is empty when Claude Code kept the thinking hidden (the default outside New Chat). */
  | { kind: 'thinking', key: string, ts: number, text: string }
  /** Output of a built-in slash command such as /context. */
  | { kind: 'output', key: string, ts: number, text: string }
  | { kind: 'tool', key: string, ts: number, name: string, summary: string | null, input: Record<string, any> | null, result: ChatToolResult | null, diff?: ChatDiff | null, answers?: ChatAnswer[] }

/** One question Claude asked (AskUserQuestion) with your answer, masked. Several picks are joined with ", ". */
export interface ChatAnswer { header: string | null, question: string, answer: string, options: { label: string, description: string | null }[] }

/** What a Write/Edit changed, as Claude Code's own patch (Settings → Show code changes). Each line starts with
 *  "+", "-" or " " (context). Masked, cut to the first 300 lines (`truncated`), read on demand and never stored. */
export interface ChatDiff { hunks: { oldStart: number, newStart: number, lines: string[] }[], added: number, removed: number, truncated: boolean }

/** `text` is masked and cut; empty for Read (the file's contents are never sent). `lines` counts the whole result. */
export interface ChatToolResult { text: string, lines: number, error: boolean, /** Pictures in it (GET /api/sessions/:id/image). */ images?: number }

export interface OpenApproval {
  id: number
  toolName: string | null
  summary: string | null
  /** The tool input, masked and shortened; the card reads the whole of it from /api/approvals/:id/input. */
  input: Record<string, any> | null
  until: number | null
  /** Set when `summary` is the complete request, so a list can approve it: sent back as `seen`. */
  quick: string | null
}

export interface ActivityEvent {
  id: number
  ts: number
  sessionId: string
  agentId: string | null
  projectId: string | null
  projectName: string | null
  kind: string
  toolName: string | null
  summary: string
  tone: 'neutral' | 'good' | 'warn' | 'bad' | 'info'
}

export interface LiveSnapshot {
  serverTime: number
  sessions: SessionView[]
  events: ActivityEvent[]
  today: { turns: number, tokens: number, sessions: number, failures: number }
  openApprovals: number
  /** The server's own (Windows) notifications are on and Windows shows them: the browser then sends none. */
  serverAlerts: boolean
}

export interface ObserverSettings {
  showCost: boolean
  storePrompts: boolean
  unresponsiveMinutes: number
  idleMinutes: number
  retentionDays: number
  /** Copies of the database (server/utils/backup.ts): how often, at which full hour, and how many to keep. */
  backupEvery: 'off' | 'day' | 'week'
  backupHour: number
  backupKeep: number
  /** Folder for the copies, '' = `backups` in the data folder. */
  backupFolder: string
  /** Let the PermissionRequest hook wait for an Approve/Deny from the dashboard. */
  remoteApproval: boolean
  /** How long the hook waits for a browser decision before leaving it to the normal prompt (terminal sessions). */
  remoteApprovalSeconds: number
  /** Antigravity / Desktop sessions: wait until answered (up to 1 hour). Their own prompt shows alongside. */
  remoteApprovalLong: boolean
  /** Experiment: after a turn ends, a reply typed in the dashboard wakes the session (Stop hook with asyncRewake). */
  replyFromBrowser: boolean
  /** The conversation shows each Write/Edit as a red/green diff (read from the transcript, never stored). */
  showDiffs: boolean
  /** Windows notifications from the server when a session needs you (works with no dashboard window open). */
  windowsAlerts: boolean
  /** Also notify when a turn finishes (Your turn), not only on Needs approval and Failed. */
  alertYourTurn: boolean
  /** Remind again every this many minutes while a session still waits (at most 3 times); 0 = no reminders. */
  reminderMinutes: number
  /** Notification when a plan limit has this % used, once per window; 0 = off. */
  usageWarnPercent: number
  /** Windows: an icon beside the clock with the number of chats that need you (scripts/tray.mjs). */
  trayIcon: boolean
  /** Code panel → Git: how many of the current branch's newest commits to list. */
  gitCommits: number
  /** Ask the online repository once a day whether there is a newer Crewdeck. */
  checkUpdates: boolean
  /** Install a newer version by itself when nothing is working or waiting for an approval (server/utils/update.ts). */
  autoUpdate: boolean
  /** Language of the desktop notifications: the one last chosen in the dashboard (the page itself keeps it per browser). */
  language: string
  /** What the New chat window opens with: 'last' = as in the last new chat, 'default' = Claude Code's own, else a model / an effort. */
  newChatModel: string
  newChatEffort: string
  /** The user's own instructions for every chat started in Crewdeck (server/utils/desk.ts), '' = none. */
  newChatInstructions: string
  /** Crew themes for main agents and for subagents, '' = the robots. Set through /api/crew-themes/current only. */
  crewTheme: string
  crewSubagentTheme: string
  /** USD per million tokens by model family (matched against the model id), used only for the optional API-equivalent estimate. */
  pricing: Record<string, ModelPrice>
}

/** The full hook data of an event (session panel → Raw events) is kept this many days; the event itself for `retentionDays`. */
export const RAW_DAYS = 3

/** Settings → Data → Backup. `at` 0 = no copy made yet; `error` = why the last try failed ('' = it worked). */
export interface BackupState { at: number, file: string, size: number, error: string, running: boolean, folder: string, dataDir: string }

/** USD per million tokens. cacheWrite5m / cacheWrite1h: writing to the 5-minute / 1-hour prompt cache; cacheRead: cache hits. */
export interface ModelPrice { input: number, output: number, cacheWrite5m: number, cacheWrite1h: number, cacheRead: number }

/** A file on a message. `ref` = "<root>/<folder>/<name>", served by /api/files/<ref>: root `uploads` is
 *  Claude Code's uploads folder (files attached in Claude Code), `replies` holds files sent from the dashboard. */
export interface Attachment {
  ref: string
  name: string
  kind: 'image' | 'video' | 'audio' | 'pdf' | 'file'
  /** Served from here instead of /api/files (a picture in a tool's result). */
  url?: string
}

export function attachmentKind(name: string): Attachment['kind'] {
  if (/\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(name)) return 'image'
  if (/\.(mp4|mov|webm|m4v|ogv)$/i.test(name)) return 'video'
  if (/\.(mp3|wav|m4a|ogg|oga|flac|aac)$/i.test(name)) return 'audio'
  if (/\.pdf$/i.test(name)) return 'pdf'
  return 'file'
}

/** How a file is shown rendered (code panel preview, gallery). `model`: the 3D viewer. `office` and `scene` (3D files
 *  no browser can draw): no preview, opened in their app. */
export type PreviewKind = 'md' | 'html' | 'svg' | 'image' | 'video' | 'pdf' | 'office' | 'model' | 'scene'
export function previewKind(name: string): PreviewKind | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''
  if (['md', 'mdx', 'markdown'].includes(ext)) return 'md'
  if (['html', 'htm'].includes(ext)) return 'html'
  if (ext === 'svg') return 'svg'
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico'].includes(ext)) return 'image'
  if (['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext)) return 'video'
  if (ext === 'pdf') return 'pdf'
  if (['glb', 'gltf'].includes(ext)) return 'model'
  if (['blend', 'fbx'].includes(ext)) return 'scene'
  if (['docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'odt', 'ods', 'odp', 'csv', 'rtf'].includes(ext)) return 'office'
  return null
}
/** Gallery groups. */
export type GalleryGroup = 'design' | 'image' | 'model' | 'doc'
export const GALLERY_GROUP: Record<PreviewKind, GalleryGroup> = { html: 'design', svg: 'design', image: 'image', video: 'image', md: 'doc', pdf: 'doc', office: 'doc', model: 'model', scene: 'model' }

export interface GalleryItem {
  path: string
  name: string
  kind: PreviewKind
  /** Preview URL (null for office files and 3D scenes: opened in their app). */
  url: string | null
  ts: number
  tool: string
  sessionId: string
  sessionTitle: string | null
  projectId: string
  projectName: string
  exists: boolean
  size: number | null
}

/** Crewdeck's own newer version, from `git fetch` in its folder (server/utils/update.ts). `target` = the commit to go to. */
export interface AppUpdate {
  checkedAt: number | null
  /** Newest first, at most 50. */
  commits: { short: string, date: number, subject: string }[]
  target: string | null
  /** Why this copy can't update itself. */
  blocked: string | null
  /** Why the last check failed. */
  error: string | null
}
/** GET /api/server/restart. `relaunch`: the launcher or chat host changed since it started, so only closing and opening
 *  Crewdeck loads it. */
export interface ServerState {
  available: boolean
  /** A release bundle (ADR 0041): updates come from GitHub releases, and there is no source for Rebuild and restart. */
  bundle: boolean
  /** Settings → Install updates automatically can work here: a release bundle that knows a release key (ADR 0042). */
  autoUpdate: boolean
  /** This server is the first start of a new version (data folder's `version` file): from which. null otherwise. */
  updated: { from: string, to: string } | null
  /** When this server process started: another value means a restart, perhaps with a new build. */
  startedAt: number
  hostChats: boolean
  relaunch: boolean
  /** The Claude Code hook on this computer is not this version's: the install file to run again. null = it is fine. */
  reinstall: string | null
  kind: 'rebuild' | 'update'
  state: 'idle' | 'building' | 'restarting' | 'failed'
  since: number
  error: string | null
  log: string
  update: AppUpdate
}

export function totalTokens(t: TokenTotals | null | undefined): number {
  if (!t) return 0
  return t.input + t.output + t.cacheRead + t.cacheWrite
}

/** Longest text of Settings → Instructions for new chats: it goes along on the command line and with every request. */
export const MAX_INSTRUCTIONS = 4000
export const DEFAULT_SETTINGS: ObserverSettings = {
  showCost: false,
  storePrompts: true,
  unresponsiveMinutes: 10,
  idleMinutes: 30,
  retentionDays: 30,
  backupEvery: 'day',
  backupHour: 12,
  backupKeep: 3,
  backupFolder: '',
  remoteApproval: false,
  remoteApprovalSeconds: 60,
  remoteApprovalLong: true,
  replyFromBrowser: false,
  showDiffs: true,
  windowsAlerts: true,
  alertYourTurn: false,
  reminderMinutes: 10,
  usageWarnPercent: 90,
  trayIcon: true,
  gitCommits: 30,
  checkUpdates: true,
  autoUpdate: false,
  language: 'en',
  newChatModel: 'last',
  newChatEffort: 'last',
  newChatInstructions: '',
  crewTheme: '',
  crewSubagentTheme: '',
  // API list prices of the newest model in each family (platform.claude.com/docs/en/about-claude/pricing, read 2026-12-14):
  // Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5 (prompts up to 100K tokens). Older versions in a family cost more.
  pricing: {
    fable: { input: 8, output: 40, cacheWrite5m: 10, cacheWrite1h: 16, cacheRead: 0.2 },
    opus: { input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2 },
    sonnet: { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1 },
    haiku: { input: 0.1, output: 0.5, cacheWrite5m: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01 }
  }
}

/** Plan usage limits from Claude Code (hook.mjs --status / --limits). `models`: per-model weekly windows (e.g. Fable),
 *  only from --limits. `at` = when the last reading arrived. */
export interface LimitWindow { usedPct: number, resetsAt: number, /** Read from the usage endpoint (hook.mjs --limits), not a status line. */ exact?: boolean }
export interface PlanLimits { fiveHour: LimitWindow | null, sevenDay: LimitWindow | null, models: (LimitWindow & { name: string })[], at: number }
