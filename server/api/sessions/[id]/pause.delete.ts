// Undo a Pause. Agents that were already told keep the instruction; the others are no longer told.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  useDb().prepare('UPDATE sessions SET pause_requested = NULL WHERE id = ?').run(id)
  publishSession(id)
  return { ok: true }
})
