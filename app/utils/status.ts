import type { AgentStatus, AgentView, SessionStatus, SessionView } from '#shared/types'
import { WORKING_STATUSES } from '#shared/types'

export interface StatusMeta {
  label: string
  icon: string
  /** pill classes */
  pill: string
  /** solid dot / edge colour */
  dot: string
  edge: string
  /** label colour on a plain surface */
  text: string
  pulse?: boolean
  rank: number
}

// Three greens, far apart: Thinking yellow-green (lime), Running blue-green (teal), Completed dark green (owner, 2026-12-24).
export const SESSION_STATUS: Record<SessionStatus, StatusMeta> = {
  needs_approval: { label: 'Needs approval', icon: 'i-lucide-hand', pill: 'bg-amber-400 text-amber-950 dark:bg-amber-400 dark:text-amber-950', dot: 'bg-amber-500', edge: 'border-l-amber-500', text: 'text-amber-700 dark:text-amber-400', rank: 0 },
  failed: { label: 'Failed', icon: 'i-lucide-circle-x', pill: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300', dot: 'bg-red-500', edge: 'border-l-red-500', text: 'text-red-700 dark:text-red-400', rank: 1 },
  unresponsive: { label: 'Unresponsive', icon: 'i-lucide-clock-alert', pill: 'bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300', dot: 'bg-orange-500', edge: 'border-l-orange-500', text: 'text-orange-700 dark:text-orange-400', rank: 2 },
  your_turn: { label: 'Your turn', icon: 'i-lucide-message-circle-reply', pill: 'bg-fuchsia-100 text-fuchsia-900 dark:bg-fuchsia-400/15 dark:text-fuchsia-200', dot: 'bg-fuchsia-400', edge: 'border-l-fuchsia-400', text: 'text-fuchsia-800 dark:text-fuchsia-300', rank: 3 },
  running_tool: { label: 'Running', icon: 'i-lucide-play', pill: 'bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-300', dot: 'bg-teal-500', edge: 'border-l-teal-500', text: 'text-teal-700 dark:text-teal-400', pulse: true, rank: 4 },
  thinking: { label: 'Thinking', icon: 'i-lucide-sparkles', pill: 'bg-lime-100 text-lime-900 dark:bg-lime-400/15 dark:text-lime-200', dot: 'bg-lime-500', edge: 'border-l-lime-400', text: 'text-lime-700 dark:text-lime-300', pulse: true, rank: 5 },
  waiting_subagent: { label: 'Waiting on subagent', icon: 'i-lucide-git-branch', pill: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300', dot: 'bg-sky-500', edge: 'border-l-sky-500', text: 'text-sky-700 dark:text-sky-400', pulse: true, rank: 6 },
  idle: { label: 'Idle', icon: 'i-lucide-moon', pill: 'bg-stone-100 text-stone-600 dark:bg-stone-500/15 dark:text-stone-400', dot: 'bg-stone-400', edge: 'border-l-stone-300 dark:border-l-stone-600', text: 'text-muted', rank: 7 },
  ended: { label: 'Ended', icon: 'i-lucide-circle-stop', pill: 'bg-stone-100 text-stone-500 dark:bg-stone-500/10 dark:text-stone-400', dot: 'bg-stone-300', edge: 'border-l-stone-200 dark:border-l-stone-700', text: 'text-muted', rank: 8 }
}

/** Pause pressed and the session still works: its own colour (violet, used by no status), so "being paused" reads at a glance. */
const PAUSING: StatusMeta = { label: 'Pausing', icon: 'i-lucide-pause', pill: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300', dot: 'bg-violet-500', edge: 'border-l-violet-500', text: 'text-violet-700 dark:text-violet-400', pulse: true, rank: 5 }
export const PAUSING_RING = 'border-violet-600 dark:border-violet-400'
export const isPausing = (s: SessionView) => (s.pause === 'requested' || s.pause === 'told') && (WORKING_STATUSES as string[]).includes(s.status)
/** How a session looks: its status, or the Pause look while a Pause is under way ("Pausing" once its main agent has the instruction). */
export function sessionMeta(s: SessionView): StatusMeta {
  if (isPausing(s)) return { ...PAUSING, label: s.pause === 'told' ? 'Pausing' : 'Pause requested' }
  return SESSION_STATUS[s.status] ?? SESSION_STATUS.idle
}

export const AGENT_STATUS: Record<AgentStatus, StatusMeta> = {
  working: { label: 'Working', icon: 'i-lucide-loader', pill: 'bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-300', dot: 'bg-teal-500', edge: 'border-l-teal-500', text: 'text-teal-700 dark:text-teal-400', pulse: true, rank: 1 },
  needs_approval: SESSION_STATUS.needs_approval,
  completed: { label: 'Completed', icon: 'i-lucide-check', pill: 'bg-green-800/15 text-green-900 dark:bg-green-900/60 dark:text-green-500', dot: 'bg-stone-400 dark:bg-stone-500', edge: 'border-l-green-800/60', text: 'text-muted', rank: 3 },
  failed: SESSION_STATUS.failed,
  stopped: { label: 'Stopped', icon: 'i-lucide-square', pill: 'bg-stone-100 text-stone-500 dark:bg-stone-500/10 dark:text-stone-400', dot: 'bg-stone-400', edge: 'border-l-stone-300', text: 'text-muted', rank: 4 }
}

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
