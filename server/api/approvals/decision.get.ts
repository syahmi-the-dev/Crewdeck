// Polled by a waiting PermissionRequest hook: has the dashboard decided?
export default defineEventHandler((event) => {
  requireHookToken(event)
  const db = useDb()
  const rid = String(getQuery(event).rid ?? '')
  const a = db.prepare('SELECT id, decision, decision_data, resolved_at, remote_until FROM approvals WHERE request_id = ?').get(rid) as Record<string, any> | undefined
  if (!a) return { state: 'unknown' }
  if (a.decision) {
    const data = a.decision_data ? JSON.parse(a.decision_data) : {}
    // Handed over exactly as typed; from now on only a masked copy is kept.
    if (a.decision_data) db.prepare('UPDATE approvals SET decision_data = ? WHERE id = ?').run(JSON.stringify(maskDeep(data, 2000)), a.id)
    return { state: a.decision, ...data }
  }
  // Answered in Claude Code itself, or the wait is over.
  if (a.resolved_at || a.remote_until <= Date.now()) return { state: 'gone' }
  return { state: 'pending' }
})
