export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ id: string, name: string | null }>(event)
  const name = body?.name?.trim() || null
  useDb().prepare('UPDATE projects SET display_name = ? WHERE id = ?').run(name, body.id)
  return { ok: true }
})
