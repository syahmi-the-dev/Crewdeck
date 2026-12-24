import { existsSync } from 'node:fs'

export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const db = useDb()
  const last = db.prepare('SELECT MAX(ts) AS ts, COUNT(*) AS n FROM events').get() as any
  const projectsDir = process.env.CLAUDE_PROJECTS_DIR
  return {
    ok: true,
    name: 'Crewdeck',
    serverTime: Date.now(),
    lastEventAt: last.ts ?? null,
    eventCount: last.n,
    listeners: listenerCount(),
    tokenRequired: !!process.env.OBSERVER_TOKEN,
    transcripts: projectsDir ? (existsSync(projectsDir) ? 'mounted' : 'missing') : 'local'
  }
})
