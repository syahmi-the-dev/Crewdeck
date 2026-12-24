// Projects → colour of the project's name badge on the board ({id, color}: '#rrggbb', or null to go back to the
// palette's colour, else a new automatic one). The board's sessions of that project are published again, so open dashboards recolour.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ id?: unknown, color?: unknown }>(event)
  const id = String(body?.id ?? '')
  const color = body?.color ?? null
  if (color !== null && !isHexColor(color)) throw createError({ statusCode: 400, statusMessage: 'Colour must be #rrggbb' })
  const db = useDb()
  const before = db.prepare('SELECT name, color FROM projects WHERE id = ?').get(id) as { name: string, color: string | null } | undefined
  if (!db.prepare('UPDATE projects SET color = ? WHERE id = ?').run(color && color.toLowerCase(), id).changes) throw createError({ statusCode: 404, statusMessage: 'No such project' })
  if (color === null && before) ensureProjectColor(id, before.name, before.color ? [before.color] : [])
  for (const sid of liveSessionIds(Date.now())) {
    if ((db.prepare('SELECT project_id FROM sessions WHERE id = ?').get(sid) as { project_id: string } | undefined)?.project_id === id) publishSession(sid)
  }
  return { ok: true }
})
