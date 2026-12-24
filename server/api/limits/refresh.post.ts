// Refresh in the navbar: the next Claude Code hook event fetches a fresh reading (hook.mjs --limits, 0 tokens).
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  requestLimits()
  return { ok: true }
})
