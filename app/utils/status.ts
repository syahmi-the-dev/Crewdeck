import type { AgentStatus, AgentView, SessionStatus, SessionView } from '#shared/types'
import { WORKING_STATUSES } from '#shared/types'
import type { ColorStatus } from './colors'

export interface StatusMeta {
  label: string
  icon: string
  /** Classes; the colours themselves are in main.css (`.st-<status>`). pill: filled label. */
  pill: string
  dot: string
  /** Left edge of a card. */
  edge: string
  /** Label colour on a plain surface. */
  text: string
  /** Border of the robot's circle and card, and what is behind the robot. */
  ring: string
  fill: string
  pulse?: boolean
  rank: number
}

const look = (key: ColorStatus) => ({ pill: `st-${key} st-pill`, dot: `st-${key} st-dot`, edge: `st-${key} st-edge`, text: `st-${key} st-ink`, ring: `st-${key} st-ring`, fill: `st-${key} st-fill` })

// Three greens, far apart: Thinking yellow-green (lime), Running blue-green (teal), Completed dark green (owner, 2026-12-24).
export const SESSION_STATUS: Record<SessionStatus, StatusMeta> = {
  needs_approval: { get label() { return tr('Needs approval') }, icon: 'i-lucide-hand', ...look('needs_approval'), rank: 0 },
  failed: { get label() { return tr('Failed') }, icon: 'i-lucide-circle-x', ...look('failed'), rank: 1 },
  unresponsive: { get label() { return tr('Unresponsive') }, icon: 'i-lucide-clock-alert', ...look('unresponsive'), rank: 2 },
  your_turn: { get label() { return tr('Your turn') }, icon: 'i-lucide-message-circle-reply', ...look('your_turn'), rank: 3 },
  running_tool: { get label() { return tr('Running') }, icon: 'i-lucide-play', ...look('running_tool'), pulse: true, rank: 4 },
  thinking: { get label() { return tr('Thinking') }, icon: 'i-lucide-sparkles', ...look('thinking'), pulse: true, rank: 5 },
  waiting_subagent: { get label() { return tr('Waiting on subagent') }, icon: 'i-lucide-git-branch', ...look('waiting_subagent'), pulse: true, rank: 6 },
  idle: { get label() { return tr('Idle') }, icon: 'i-lucide-moon', ...look('idle'), rank: 7 },
  ended: { get label() { return tr('Ended') }, icon: 'i-lucide-circle-stop', ...look('ended'), rank: 8 }
}

/** Pause pressed and the session still works: its own colour (used by no status), so "being paused" reads at a glance. */
const PAUSING: StatusMeta = { get label() { return tr('Pausing') }, icon: 'i-lucide-pause', ...look('pausing'), pulse: true, rank: 5 }
/** Failed because the plan's limit is used up: nothing is broken, it only has to wait. */
const RATE_LIMITED: StatusMeta = { get label() { return tr('Rate limited') }, icon: 'i-lucide-hourglass', ...look('rate_limited'), rank: 1 }
export const isPausing = (s: SessionView) => (s.pause === 'requested' || s.pause === 'told') && (WORKING_STATUSES as string[]).includes(s.status)
/** How a session looks: its status, or the Pause look while a Pause is under way ("Pausing" once its main agent has the instruction). */
export function sessionMeta(s: Pick<SessionView, 'status' | 'pause' | 'failureReason'>): StatusMeta {
  if (isPausing(s as SessionView)) return { ...PAUSING, label: s.pause === 'told' ? tr('Pausing') : tr('Pause requested') }
  if (s.status === 'failed' && /^rate_limit/.test(s.failureReason ?? '')) return RATE_LIMITED
  return SESSION_STATUS[s.status] ?? SESSION_STATUS.idle
}

export const AGENT_STATUS: Record<AgentStatus, StatusMeta> = {
  working: { get label() { return tr('Working') }, icon: 'i-lucide-loader', ...look('running_tool'), pulse: true, rank: 1 },
  needs_approval: SESSION_STATUS.needs_approval,
  completed: { get label() { return tr('Completed') }, icon: 'i-lucide-check', ...look('completed'), rank: 3 },
  failed: SESSION_STATUS.failed,
  stopped: { get label() { return tr('Stopped') }, icon: 'i-lucide-square', ...look('ended'), rank: 4 }
}

/** Settings → Colours: the label and icon of each look. */
export const COLOR_LOOKS: Record<ColorStatus, StatusMeta> = { ...SESSION_STATUS, pausing: PAUSING, rate_limited: RATE_LIMITED, completed: AGENT_STATUS.completed }

/** How a subagent looks: while it works, Running or Thinking (no tool call open), in the main agent's colours. */
export function agentMeta(a: AgentView): StatusMeta {
  if (a.status === 'working') return SESSION_STATUS[a.currentTool ? 'running_tool' : 'thinking']
  return AGENT_STATUS[a.status] ?? AGENT_STATUS.stopped
}

export const STATUS_ORDER = Object.keys(SESSION_STATUS) as SessionStatus[]

export function agentIcon(type: string | null | undefined): string {
  const t = (type ?? '').toLowerCase()
  if (t === 'session') return 'i-lucide-square-terminal'
  if (t.includes('explore')) return 'i-lucide-telescope'
  if (t.includes('plan')) return 'i-lucide-map'
  if (t.includes('review')) return 'i-lucide-scan-eye'
  if (t.includes('test')) return 'i-lucide-flask-conical'
  if (t.includes('research')) return 'i-lucide-book-open'
  if (t.includes('general')) return 'i-lucide-bot'
  return 'i-lucide-bot'
}

export function sourceIcon(source: string | null | undefined): string {
  const s = (source ?? '').toLowerCase()
  if (s.includes('antigravity')) return 'i-lucide-orbit'
  if (s.includes('desktop')) return 'i-lucide-monitor'
  if (s.includes('terminal')) return 'i-lucide-terminal'
  return 'i-lucide-circle-help'
}

export function toneDot(tone: string): string {
  return tone === 'good' ? 'bg-green-500' : tone === 'bad' ? 'bg-red-500' : tone === 'warn' ? 'bg-amber-500' : tone === 'info' ? 'bg-sky-500' : 'bg-stone-300 dark:bg-stone-600'
}
