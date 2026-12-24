// Undo of Projects → remove from the list.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  useDb().prepare('UPDATE projects SET hidden_at = NULL WHERE id = ?').run(String(getQuery(event).id ?? ''))
  return { ok: true }
})
