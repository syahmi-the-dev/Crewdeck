// Stop a working session: its next tool call (any agent) ends the turn instead of running.
// Works only while the session's tool hook waits for answers (hooks/install.mjs --stop).
import type { SessionStatus } from '#shared/types'
import { WORKING_STATUSES } from '#shared/types'

export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  // A Desk chat stops at once (like Esc in Claude Code), without waiting for a tool call.
  if (deskView(id)?.alive) {
    interruptDesk(id)
    return { ok: true, interrupted: true }
  }
  const db = useDb()
  const s = db.prepare('SELECT status, stop_gate FROM sessions WHERE id = ?').get(id) as { status: SessionStatus, stop_gate: number | null } | undefined
  if (!s) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  if (!s.stop_gate) throw createError({ statusCode: 409, statusMessage: "This session's hook can't stop it (node hooks/install.mjs --stop)" })
  if (!WORKING_STATUSES.includes(s.status)) throw createError({ statusCode: 409, statusMessage: 'Nothing to stop: Claude is not working' })
  db.prepare('UPDATE sessions SET stop_requested = ? WHERE id = ?').run(Date.now(), id)
  publishSession(id)
  return { ok: true }
})
