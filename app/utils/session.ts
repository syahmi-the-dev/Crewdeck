import type { AgentView, SessionView } from '#shared/types'
import { ATTENTION_STATUSES, WORKING_STATUSES } from '#shared/types'

/** One line on what a session is doing right now. Shared across Live and the project page's cards. */
export function sessionPhase(x: SessionView, now: number): string {
  const working = x.agents.filter(a => !a.isMain && (a.status === 'working' || a.status === 'needs_approval')).length
  // Pause from the dashboard, while the session still works: has its main agent been handed the instruction yet?
  if ((WORKING_STATUSES as string[]).includes(x.status) && x.pause === 'requested') return 'Pause requested · waiting for its next tool call'
  if ((WORKING_STATUSES as string[]).includes(x.status) && x.pause === 'told') return 'Told to pause · wrapping up'
  if (x.status === 'running_tool' && x.openTool) return `Running ${x.openTool} · ${formatDuration(now - (x.openToolSince ?? now))}`
  if (x.status === 'needs_approval') return x.statusDetail ? `Wants: ${x.statusDetail}` : 'Waiting for your approval'
  if (x.status === 'failed') return formatFailureReason(x.failureReason ?? x.statusDetail ?? 'Turn failed')
  if (x.status === 'unresponsive') return x.statusDetail ?? 'No recent activity'
  if (x.status === 'your_turn' && (x.statusDetail === 'Stopped from Crewdeck' || x.statusDetail === 'Paused from Crewdeck')) return `${x.statusDetail} ${formatAgo(x.statusSince, now)}`
  // Turn over, but a background task will wake it: say so, else it looks finished.
  if ((x.status === 'your_turn' || x.status === 'idle') && x.backgroundTasks?.length) {
    const t = x.backgroundTasks[0]!
    const more = x.backgroundTasks.length > 1 ? ` (+${x.backgroundTasks.length - 1} more)` : ''
    return `Waiting on background ${t.kind === 'monitor' ? 'monitor' : 'task'}: ${t.label} · ${formatDuration(now - t.startedAt)}${more}`
  }
  if (x.status === 'your_turn') return x.statusDetail === 'Interrupted' ? 'Interrupted, waiting for you' : `Finished ${formatAgo(x.statusSince, now)}`
  if (x.status === 'waiting_subagent') return `Waiting on ${working || 1} subagent${(working || 1) === 1 ? '' : 's'}`
  if (x.status === 'thinking') return 'Thinking'
  if (x.status === 'ended') return `Ended${x.endReason ? ` · ${x.endReason.replace(/_/g, ' ')}` : ''}`
  return 'Idle'
}

/** Main agent's model + reasoning effort (falling back to session.model until transcript is read). */
export function sessionModelEffort(s: SessionView): string | null {
  const main = s.agents.find(a => a.isMain)
  return modelEffortLabel(main?.model ?? s.model, main?.effort ?? null)
}

/** Second line of a subagent row: what it is doing now, or how it ended. */
export function agentAction(a: AgentView): string {
  if (a.status === 'needs_approval') return a.currentTool ? `Waiting for approval: ${a.currentTool}` : 'Waiting for approval'
  if (a.status === 'working') return a.currentTool ?? 'Thinking'
  const calls = plural(a.toolCalls, 'tool call')
  return a.status === 'completed' ? `Done · ${calls}` : a.status === 'failed' ? `Failed · ${calls}` : `Stopped · ${calls}`
}

export type SessionBucket = 'needs' | 'problem' | 'working' | 'quiet'
export const BUCKETS: { key: SessionBucket, label: string, statuses: string[] }[] = [
  { key: 'needs', label: 'Needs you', statuses: ['needs_approval', 'your_turn'] },
  { key: 'problem', label: 'Failed or stuck', statuses: ['failed', 'unresponsive'] },
  { key: 'working', label: 'Working', statuses: [...WORKING_STATUSES] },
  { key: 'quiet', label: 'Idle', statuses: ['idle', 'ended'] }
]
export function sessionBucket(s: SessionView): SessionBucket {
  return BUCKETS.find(b => b.statuses.includes(s.status))?.key ?? 'quiet'
}
export const isAttention = (s: SessionView) => (ATTENTION_STATUSES as string[]).includes(s.status)

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
