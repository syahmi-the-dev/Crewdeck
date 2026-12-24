// Usage and execution analytics, bucketed by the viewer's local day.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const db = useDb()
  const q = getQuery(event)
  const days = Math.min(Math.max(Number(q.days) || 14, 1), 180)
  const tz = Number(q.tzOffset) || 0 // minutes, as from Date.getTimezoneOffset()
  const now = Date.now()
  const dayMs = 86_400_000
  const shift = -tz * 60_000
  const todayStart = Math.floor((now + shift) / dayMs) * dayMs - shift
  const since = todayStart - (days - 1) * dayMs
  const dayExpr = (col: string) => `CAST((${col} + ${shift}) / ${dayMs} AS INTEGER)`

  const usage = db.prepare(`SELECT ${dayExpr('ts')} AS d, SUM(input) AS input, SUM(output) AS output, SUM(cache_read) AS cacheRead, SUM(cache_write) AS cacheWrite
    FROM usage WHERE ts >= ? GROUP BY d`).all(since) as any[]
  const turns = db.prepare(`SELECT ${dayExpr('ts')} AS d, SUM(CASE WHEN kind = 'turn.finished' THEN 1 ELSE 0 END) AS turns,
      SUM(CASE WHEN kind = 'turn.failed' THEN 1 ELSE 0 END) AS failures
    FROM events WHERE ts >= ? AND kind IN ('turn.finished','turn.failed') GROUP BY d`).all(since) as any[]
  const waits = db.prepare(`SELECT ${dayExpr('requested_at')} AS d, SUM(resolved_at - requested_at) AS ms, COUNT(*) AS n
    FROM approvals WHERE requested_at >= ? AND resolved_at IS NOT NULL AND outcome IN ('allowed','denied') GROUP BY d`).all(since) as any[]

  const byDay = []
  for (let i = 0; i < days; i++) {
    const start = since + i * dayMs
    const d = Math.floor((start + shift) / dayMs)
    const u = usage.find(r => r.d === d) ?? {}
    const t = turns.find(r => r.d === d) ?? {}
    const w = waits.find(r => r.d === d) ?? {}
    byDay.push({
      day: start,
      input: u.input ?? 0, output: u.output ?? 0, cacheRead: u.cacheRead ?? 0, cacheWrite: u.cacheWrite ?? 0,
      turns: t.turns ?? 0, failures: t.failures ?? 0,
      approvalWaitMs: w.ms ?? 0, approvals: w.n ?? 0
    })
  }

  const byProject = db.prepare(`SELECT s.project_id AS id, COALESCE(p.display_name, p.name) AS name,
      SUM(u.input) AS input, SUM(u.output) AS output, SUM(u.cache_read) AS cacheRead, SUM(u.cache_write) AS cacheWrite
    FROM usage u JOIN sessions s ON s.id = u.session_id LEFT JOIN projects p ON p.id = s.project_id
    WHERE u.ts >= ? GROUP BY s.project_id ORDER BY SUM(u.input + u.output + u.cache_read + u.cache_write) DESC LIMIT 12`).all(since)
  const byModel = db.prepare(`SELECT COALESCE(model, 'unknown') AS model, SUM(input) AS input, SUM(output) AS output, SUM(cache_read) AS cacheRead, SUM(cache_write) AS cacheWrite,
      SUM(cache_write_1h) AS cacheWrite1h
    FROM usage WHERE ts >= ? GROUP BY model ORDER BY SUM(input + output + cache_read + cache_write) DESC`).all(since)
  const byAgentType = db.prepare(`SELECT CASE WHEN a.is_main = 1 THEN 'Session' ELSE a.type END AS type,
      SUM(u.input + u.output + u.cache_read + u.cache_write) AS tokens, COUNT(DISTINCT a.id) AS agents
    FROM usage u JOIN agents a ON a.id = u.agent_id WHERE u.ts >= ? GROUP BY 1 ORDER BY tokens DESC`).all(since)
  const tools = db.prepare(`SELECT tool_name AS name, COUNT(*) AS calls, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failed,
      CAST(AVG(duration_ms) AS INTEGER) AS avgMs, MAX(duration_ms) AS maxMs
    FROM tool_calls WHERE started_at >= ? GROUP BY tool_name ORDER BY calls DESC LIMIT 20`).all(since)
  const waiting = db.prepare('SELECT COALESCE(SUM(waiting_ms), 0) AS ms FROM sessions WHERE last_event_at >= ?').get(since) as any

  // Per project per ISO week (Monday start, viewer's local days). Day number 0 = Thursday, so (d + 3) / 7 counts Monday-weeks.
  // A week only partly inside the range holds just its days in range.
  const weekRows = db.prepare(`SELECT ${dayExpr('u.ts')} AS d, s.project_id AS id, COALESCE(p.display_name, p.name) AS name,
      SUM(u.input + u.output + u.cache_read + u.cache_write) AS tokens
    FROM usage u JOIN sessions s ON s.id = u.session_id LEFT JOIN projects p ON p.id = s.project_id
    WHERE u.ts >= ? GROUP BY d, s.project_id`).all(since) as any[]
  const weekStarts = new Set<number>()
  const perProject = new Map<string, { id: string, name: string, total: number, weeks: Map<number, number> }>()
  for (const r of weekRows) {
    const w = Math.floor((r.d + 3) / 7) * 7 - 3 // local day number of that week's Monday
    weekStarts.add(w)
    const e = perProject.get(r.id) ?? { id: r.id, name: r.name || r.id, total: 0, weeks: new Map() }
    e.total += r.tokens ?? 0
    e.weeks.set(w, (e.weeks.get(w) ?? 0) + (r.tokens ?? 0))
    perProject.set(r.id, e)
  }
  const weekList = [...weekStarts].sort((a, b) => a - b)
  const ranked = [...perProject.values()].sort((a, b) => b.total - a.total)
  const rowOf = (id: string | null, name: string, list: typeof ranked) => ({
    id, name, total: list.reduce((a, e) => a + e.total, 0),
    weeks: weekList.map(w => list.reduce((a, e) => a + (e.weeks.get(w) ?? 0), 0))
  })
  const byWeek = {
    weeks: weekList.map(w => w * dayMs - shift), // local midnight of each Monday, epoch ms
    projects: [
      ...ranked.slice(0, 8).map(e => rowOf(e.id, e.name, [e])),
      ...(ranked.length > 8 ? [rowOf(null, 'Other', ranked.slice(8))] : [])
    ]
  }

  // Most expensive sessions: top 10 by tokens in range, with their per-model split (for the optional cost estimate).
  const top = db.prepare(`SELECT s.id, s.title, s.last_prompt AS lastPrompt, s.project_id AS projectId, COALESCE(p.display_name, p.name) AS project,
      s.started_at AS startedAt, s.last_event_at AS lastEventAt, SUM(u.input + u.output + u.cache_read + u.cache_write) AS tokens
    FROM usage u JOIN sessions s ON s.id = u.session_id LEFT JOIN projects p ON p.id = s.project_id
    WHERE u.ts >= ? GROUP BY s.id ORDER BY tokens DESC LIMIT 10`).all(since) as any[]
  const modelsOf = db.prepare(`SELECT COALESCE(model, 'unknown') AS model, SUM(input) AS input, SUM(output) AS output, SUM(cache_read) AS cacheRead,
      SUM(cache_write) AS cacheWrite, SUM(cache_write_1h) AS cacheWrite1h FROM usage WHERE session_id = ? AND ts >= ? GROUP BY model ORDER BY SUM(input + output + cache_read + cache_write) DESC`)
  const topSessions = top.map(t => ({ ...t, models: modelsOf.all(t.id, since) }))

  return { days, since, byWeek, topSessions, byDay, byProject, byModel, byAgentType, tools, waitingMs: waiting.ms, settings: getSettings() }
})
