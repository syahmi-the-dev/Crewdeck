import type { LiveSnapshot } from '#shared/types'

export default defineEventHandler((event): LiveSnapshot => {
  requireDashboardRead(event)
  const db = useDb()
  const q = getQuery(event)
  const now = Date.now()
  const since = Number(q.since) || now - 24 * 3600_000
  const sessions = liveSessionIds(now).map(buildSessionView).filter(Boolean) as LiveSnapshot['sessions']
  const turns = (db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'turn.finished' AND ts >= ?").get(since) as any).n
  const failures = (db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'turn.failed' AND ts >= ?").get(since) as any).n
  const tokens = (db.prepare('SELECT COALESCE(SUM(input + output + cache_read + cache_write), 0) AS n FROM usage WHERE ts >= ?').get(since) as any).n
  const sessionsToday = (db.prepare(`SELECT COUNT(*) AS n FROM sessions s WHERE s.last_event_at >= ? AND ${USED_SESSION_SQL}`).get(since) as any).n
  const openApprovals = (db.prepare('SELECT COUNT(*) AS n FROM approvals WHERE resolved_at IS NULL').get() as any).n
  return {
    serverTime: now,
    sessions,
    // Subagent tool calls come in their own batch so they can't crowd out prompts and approvals.
    events: [...feedEvents({ limit: 120 }), ...feedEvents({ limit: 100, subagentTools: true })].sort((a, b) => b.ts - a.ts || b.id - a.id),
    today: { turns, tokens, sessions: sessionsToday, failures },
    openApprovals,
    serverAlerts: serverAlertsShown()
  }
})
