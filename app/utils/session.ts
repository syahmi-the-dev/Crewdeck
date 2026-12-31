import type { AgentView, SessionView } from '#shared/types'
import { ATTENTION_STATUSES, NESTED, WORKING_STATUSES } from '#shared/types'

/** One line on what a session is doing right now. Shared across Live and the project page's cards. */
export function sessionPhase(x: SessionView, now: number): string {
  const working = x.agents.filter(a => !a.isMain && (a.status === 'working' || a.status === 'needs_approval')).length
  // Pause from the dashboard, while the session still works: has its main agent been handed the instruction yet?
  if ((WORKING_STATUSES as string[]).includes(x.status) && x.pause === 'requested') return tr('Pause requested · waiting for its next tool call')
  if ((WORKING_STATUSES as string[]).includes(x.status) && x.pause === 'told') return tr('Told to pause · wrapping up')
  if (x.status === 'running_tool' && x.openTool) return tr('Running {tool} · {time}', { tool: x.openTool, time: formatDuration(now - (x.openToolSince ?? now)) })
  if (x.status === 'needs_approval') return x.statusDetail ? tr('Wants: {what}', { what: x.statusDetail }) : tr('Waiting for your approval')
  if (x.status === 'failed') return formatFailureReason(x.failureReason ?? x.statusDetail ?? tr('Turn failed'))
  if (x.status === 'unresponsive') return x.statusDetail ? trServer(x.statusDetail) : tr('No recent activity')
  if (x.status === 'your_turn' && x.statusDetail === 'Stopped from Crewdeck') return tr('Stopped from Crewdeck {ago}', { ago: formatAgo(x.statusSince, now) })
  if (x.status === 'your_turn' && x.statusDetail === 'Paused from Crewdeck') return tr('Paused from Crewdeck {ago}', { ago: formatAgo(x.statusSince, now) })
  // Turn over, but a background task will wake it: say so, else it looks finished.
  if ((x.status === 'your_turn' || x.status === 'idle') && x.backgroundTasks?.length) {
    const t = x.backgroundTasks[0]!
    const more = x.backgroundTasks.length > 1 ? ` ${tr('(+{n} more)', { n: x.backgroundTasks.length - 1 })}` : ''
    const about = { label: t.label, time: formatDuration(now - t.startedAt) }
    return `${t.kind === 'monitor' ? tr('Waiting on background monitor: {label} · {time}', about) : tr('Waiting on background task: {label} · {time}', about)}${more}`
  }
  if (x.status === 'your_turn') return x.statusDetail === 'Interrupted' ? tr('Interrupted, waiting for you') : tr('Finished {ago}', { ago: formatAgo(x.statusSince, now) })
  if (x.status === 'waiting_subagent') return trn(working || 1, 'Waiting on {n} subagent', 'Waiting on {n} subagents')
  if (x.status === 'thinking') return x.statusDetail?.startsWith('Compacting') ? tr('Compacting the conversation') : tr('Thinking')
  if (x.status === 'ended') return `${tr('Ended')}${x.endReason ? ` · ${x.endReason.replace(/_/g, ' ')}` : ''}`
  return tr('Idle')
}

/** Where a session runs, as shown. A New Chat is stored as "Desk" (the hook writes it, and old rows have it). */
export const sourceLabel = (source: string) => source === 'Desk' ? 'Crewdeck' : source === NESTED ? tr('Started by a chat') : source

/** Main agent's model + reasoning effort (falling back to session.model until transcript is read). */
export function sessionModelEffort(s: SessionView): string | null {
  const main = s.agents.find(a => a.isMain)
  return modelEffortLabel(main?.model ?? s.model, main?.effort ?? null)
}

/** Second line of a subagent row: what it is doing now, or how it ended. */
export function agentAction(a: AgentView): string {
  if (a.status === 'needs_approval') return a.currentTool ? tr('Waiting for approval: {tool}', { tool: a.currentTool }) : tr('Waiting for approval')
  if (a.status === 'working') return a.currentTool ?? tr('Thinking')
  const calls = plural(a.toolCalls, 'tool call')
  return a.status === 'completed' ? tr('Done · {calls}', { calls }) : a.status === 'failed' ? tr('Failed · {calls}', { calls }) : tr('Stopped · {calls}', { calls })
}

export type SessionBucket = 'needs' | 'problem' | 'working' | 'quiet'
export const BUCKETS: { key: SessionBucket, label: string, statuses: string[] }[] = [
  { key: 'needs', get label() { return tr('Needs you') }, statuses: ['needs_approval', 'your_turn'] },
  { key: 'problem', get label() { return tr('Failed or stuck') }, statuses: ['failed', 'unresponsive'] },
  { key: 'working', get label() { return tr('Working') }, statuses: [...WORKING_STATUSES] },
  { key: 'quiet', get label() { return tr('Idle') }, statuses: ['idle', 'ended'] }
]
export function sessionBucket(s: SessionView): SessionBucket {
  return BUCKETS.find(b => b.statuses.includes(s.status))?.key ?? 'quiet'
}
export const isAttention = (s: SessionView) => (ATTENTION_STATUSES as string[]).includes(s.status)

// The words plural() is called with, as whole phrases: other languages have no plural s. A word not here stays as written.
const COUNTED: Record<string, (n: number) => string> = {
  'line': n => trn(n, '{n} line', '{n} lines'),
  'match': n => trn(n, '{n} match', '{n} matches'),
  'file': n => trn(n, '{n} file', '{n} files'),
  'note': n => trn(n, '{n} note', '{n} notes'),
  'subagent': n => trn(n, '{n} subagent', '{n} subagents'),
  'tool call': n => trn(n, '{n} tool call', '{n} tool calls')
}
export const plural = (n: number, one: string, many = `${one}s`) => COUNTED[one]?.(n) ?? `${n} ${n === 1 ? one : many}`
