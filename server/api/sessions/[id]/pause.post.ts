// Pause a working session: each of its agents is told to wrap up with its next tool call, which still runs
// (reducer pauseAtTool). Softer than Stop. Needs hook v11+ installed with --stop (hooks/install.mjs --stop).
import type { SessionStatus } from '#shared/types'
import { WORKING_STATUSES } from '#shared/types'

export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const db = useDb()
  const s = db.prepare('SELECT status, stop_gate FROM sessions WHERE id = ?').get(id) as { status: SessionStatus, stop_gate: number | null } | undefined
  if (!s) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  if (s.stop_gate !== 2) throw createError({ statusCode: 409, statusMessage: "This session's hook can't pause it (node hooks/install.mjs --stop)" })
  if (!WORKING_STATUSES.includes(s.status)) throw createError({ statusCode: 409, statusMessage: 'Nothing to pause: Claude is not working' })
  db.prepare('UPDATE sessions SET pause_requested = ? WHERE id = ?').run(Date.now(), id)
  publishSession(id)
  return { ok: true }
})
