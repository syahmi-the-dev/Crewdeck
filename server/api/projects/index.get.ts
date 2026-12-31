import { NESTED } from '#shared/types'

export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const db = useDb()
  const rows = db.prepare(`SELECT p.id, p.root_path, p.name, p.display_name, p.color, p.last_activity_at,
      COUNT(s.id) AS sessions, SUM(s.source = '${NESTED}') AS nested,
      SUM(CASE WHEN s.status IN ('thinking','running_tool','waiting_subagent') THEN 1 ELSE 0 END) AS working,
      SUM(CASE WHEN s.status IN ('needs_approval','your_turn','failed','unresponsive') THEN 1 ELSE 0 END) AS attention
    FROM projects p LEFT JOIN sessions s ON s.project_id = p.id
    WHERE p.hidden_at IS NULL
    GROUP BY p.id ORDER BY p.last_activity_at DESC`).all() as any[]
  const tokens = new Map((db.prepare(`SELECT s.project_id AS id, SUM(u.input + u.output + u.cache_read + u.cache_write) AS n
    FROM usage u JOIN sessions s ON s.id = u.session_id GROUP BY s.project_id`).all() as any[]).map(r => [r.id, r.n]))
  return rows.filter(r => !isBackgroundProject(r.id) && !(r.sessions && r.sessions === r.nested)).map(r => ({
    id: r.id,
    path: r.root_path,
    name: r.display_name || r.name,
    folderName: r.name,
    color: r.color ?? paletteColor(r.name),
    /** 'own': chosen on Projects; 'palette': from the palette file. */
    colorFrom: r.color ? 'own' : paletteColor(r.name) ? 'palette' : null,
    hasPalette: !!paletteColor(r.name),
    lastActivityAt: r.last_activity_at,
    sessions: r.sessions,
    working: r.working ?? 0,
    attention: r.attention ?? 0,
    tokens: tokens.get(r.id) ?? 0
  }))
})
