export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const db = useDb()
  const sel = `SELECT a.id, a.session_id, a.agent_id, a.tool_name, a.input_summary, a.input_json, a.requested_at, a.resolved_at, a.outcome, a.decision, a.remote_until, a.request_id,
      s.status AS session_status, s.permission_mode, s.project_id, COALESCE(p.display_name, p.name) AS project_name, p.root_path,
      ag.type AS agent_type, ag.is_main
    FROM approvals a JOIN sessions s ON s.id = a.session_id LEFT JOIN projects p ON p.id = s.project_id LEFT JOIN agents ag ON ag.id = a.agent_id`
  const strip = ({ input_json, remote_until, request_id, ...r }: Record<string, any>) => r
  return {
    // Ones the browser can still answer first: they expire.
    open: (db.prepare(`${sel} WHERE a.resolved_at IS NULL ORDER BY (a.remote_until > ?) DESC, a.requested_at ASC`).all(Date.now()) as Record<string, any>[])
      .map(r => ({ ...strip(r), approval: approvalView(r) })),
    recent: (db.prepare(`${sel} WHERE a.resolved_at IS NOT NULL ORDER BY a.requested_at DESC LIMIT 100`).all() as Record<string, any>[]).map(strip)
  }
})
