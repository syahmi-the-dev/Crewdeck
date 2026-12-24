// Hook ingest. The hook script POSTs one payload (or an array) per call.
export default defineEventHandler(async (event) => {
  requireHookToken(event)
  const body = await readBody(event)
  const list = Array.isArray(body) ? body : [body]
  let applied = 0
  let ev: ReturnType<typeof ingestRaw> = null
  for (const raw of list) if (raw && typeof raw === 'object' && (ev = ingestRaw(raw))) applied++
  // Refresh pressed in the navbar: this hook starts `hook.mjs --limits`.
  const refreshLimits = !Array.isArray(body) && body?._observer?.runtime === 'claude-code' && takeLimitsRequest() ? { refreshLimits: true } : {}
  // A tool call whose hook waits for this answer (installed with --stop): tell it to stop when Stop was pressed.
  if (!Array.isArray(body) && ev?.stoppable && ev.kind === 'tool.started') {
    if (stopAtTool(ev.sessionId, ev.agentId)) {
      return { ok: true, applied, stop: true, stopReason: 'Stopped from Crewdeck dashboard.', ...refreshLimits }
    }
  }
  // Pause pressed: this agent gets the instruction with the tool call, which still runs.
  if (!Array.isArray(body) && ev?.pausable && ev.kind === 'tool.started') {
    const pause = pauseAtTool(ev.sessionId, ev.agentId)
    if (pause) return { ok: true, applied, pause, ...refreshLimits }
  }
  // A PermissionRequest hook that may wait for a browser decision: tell it how long.
  const rid = !Array.isArray(body) && body?._observer?.decisionId
  if (rid) {
    const row = useDb().prepare('SELECT remote_until FROM approvals WHERE request_id = ?').get(String(rid)) as { remote_until: number | null } | undefined
    const waitMs = row?.remote_until ? row.remote_until - Date.now() : 0
    return { ok: true, applied, waitMs: Math.max(0, waitMs), ...refreshLimits }
  }
  return { ok: true, applied, ...refreshLimits }
})
