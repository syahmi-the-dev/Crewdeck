// Projects → remove from the list (DELETE = Undo). Only hides the row: its sessions, History and Analytics stay, and
// the project comes back by itself when a session works in that folder again or it is added again.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const id = String((await readBody<{ id?: unknown }>(event))?.id ?? '')
  const r = useDb().prepare('UPDATE projects SET hidden_at = ? WHERE id = ?').run(Date.now(), id)
  if (!r.changes) throw createError({ statusCode: 404, statusMessage: 'No such project' })
  return { ok: true }
})
