// Cancel a reply that no hook has picked up yet.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const r = useDb().prepare('UPDATE sessions SET reply_text = NULL, reply_files = NULL WHERE id = ? AND reply_text IS NOT NULL').run(id)
  if (!r.changes) throw createError({ statusCode: 409, statusMessage: 'Already sent' })
  publishSession(id)
  return { ok: true }
})
