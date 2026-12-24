// Undo a Stop that has not reached a tool call yet.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  useDb().prepare('UPDATE sessions SET stop_requested = NULL WHERE id = ?').run(id)
  publishSession(id)
  return { ok: true }
})
