// Moves a session out of the attention queue (e.g. a failed or unresponsive one you've seen).
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  const id = getRouterParam(event, 'id')!
  const db = useDb()
  const s = db.prepare('SELECT status FROM sessions WHERE id = ?').get(id) as any
  if (!s) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  if (s.status !== 'ended') {
    db.prepare("UPDATE sessions SET status = 'idle', status_since = ?, status_detail = 'Dismissed' WHERE id = ?").run(Date.now(), id)
    db.prepare("UPDATE approvals SET resolved_at = ?, outcome = 'dismissed' WHERE session_id = ? AND resolved_at IS NULL").run(Date.now(), id)
  }
  publishSession(id)
  return { ok: true }
})
