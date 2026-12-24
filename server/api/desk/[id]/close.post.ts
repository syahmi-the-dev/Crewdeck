// End a Desk chat's Claude Code process (its SessionEnd hook then marks the session Ended).
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  closeDesk(String(getRouterParam(event, 'id')))
  return { ok: true }
})
