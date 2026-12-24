export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const id = String(getQuery(event).id ?? '')
  const db = useDb()
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as any
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Project not found' })
  const ids = (db.prepare('SELECT id FROM sessions WHERE project_id = ? ORDER BY last_event_at DESC LIMIT 60').all(id) as any[]).map(r => r.id)
  const files = db.prepare(`SELECT f.path, f.tool, f.session_id, MAX(f.ts) AS ts, COUNT(*) AS edits
    FROM files_changed f JOIN sessions s ON s.id = f.session_id WHERE s.project_id = ? GROUP BY f.path ORDER BY ts DESC LIMIT 200`).all(id)
  const totals = db.prepare(`SELECT COALESCE(SUM(u.input),0) AS input, COALESCE(SUM(u.output),0) AS output, COALESCE(SUM(u.cache_read),0) AS cacheRead, COALESCE(SUM(u.cache_write),0) AS cacheWrite
    FROM usage u JOIN sessions s ON s.id = u.session_id WHERE s.project_id = ?`).get(id)
  const time = db.prepare('SELECT MIN(started_at) AS first, SUM(COALESCE(ended_at, last_event_at) - started_at) AS span, SUM(turns) AS turns FROM sessions WHERE project_id = ?').get(id)
  return {
    project: { id: p.id, path: p.root_path, name: p.display_name || p.name, folderName: p.name, lastActivityAt: p.last_activity_at },
    sessions: ids.map(buildSessionView).filter(Boolean),
    files,
    totals,
    time,
    events: feedEvents({ projectId: id, limit: 150 })
  }
})
