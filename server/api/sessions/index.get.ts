// History: searchable, filterable list of sessions. The search also looks in the stored conversation (your messages and
// Claude's replies, masked); `matches` gives each such session its newest matching message, cut around the hit.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const db = useDb()
  const q = getQuery(event)
  const where: string[] = []
  const args: unknown[] = []
  const term = typeof q.q === 'string' ? q.q.trim() : ''
  const like = `%${term.replace(/[\\%_]/g, c => `\\${c}`)}%`
  if (term) {
    where.push(`(s.id LIKE ? ESCAPE '\\' OR s.title LIKE ? ESCAPE '\\' OR s.last_prompt LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\'
      OR p.display_name LIKE ? ESCAPE '\\' OR s.model LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM messages m WHERE m.session_id = s.id AND m.text LIKE ? ESCAPE '\\'))`)
    args.push(like, like, like, like, like, like, like)
  }
  if (q.status) {
    const list = String(q.status).split(',').filter(Boolean)
    where.push(`s.status IN (${list.map(() => '?').join(',')})`)
    args.push(...list)
  }
  if (q.project) {
    where.push('s.project_id = ?')
    args.push(String(q.project))
  }
  if (q.model) {
    where.push('s.model LIKE ?')
    args.push(`%${String(q.model)}%`)
  }
  if (q.from) {
    where.push('s.last_event_at >= ?')
    args.push(Number(q.from))
  }
  if (q.to) {
    where.push('s.started_at <= ?')
    args.push(Number(q.to))
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const limit = Math.min(Number(q.limit) || 50, 200)
  const offset = Math.max(Number(q.offset) || 0, 0)
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM sessions s LEFT JOIN projects p ON p.id = s.project_id ${clause}`).get(...args) as any).n
  const ids = (db.prepare(`SELECT s.id FROM sessions s LEFT JOIN projects p ON p.id = s.project_id ${clause} ORDER BY s.last_event_at DESC LIMIT ? OFFSET ?`)
    .all(...args, limit, offset) as any[]).map(r => r.id)
  const matches: Record<string, { role: string, ts: number, text: string }> = {}
  if (term) {
    const find = db.prepare(`SELECT role, ts, text FROM messages WHERE session_id = ? AND text LIKE ? ESCAPE '\\' ORDER BY ts DESC LIMIT 1`)
    for (const id of ids) {
      const m = find.get(id, like) as { role: string, ts: number, text: string } | undefined
      if (m) matches[id] = { role: m.role, ts: m.ts, text: snippet(m.text, term) }
    }
  }
  return { total, items: ids.map(buildSessionView).filter(Boolean), matches }
})

/** About 160 characters of `text` around the first hit of `term`, on one line. */
function snippet(text: string, term: string): string {
  const flat = text.replace(/\s+/g, ' ')
  const at = flat.toLowerCase().indexOf(term.toLowerCase())
  if (at < 0) return flat.slice(0, 160)
  const start = Math.max(0, at - 60)
  const end = Math.min(flat.length, at + term.length + 100)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
}
