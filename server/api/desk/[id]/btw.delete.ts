// Dismiss a /btw answer (?btw=<id>), or all of them.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  const id = getQuery(event).btw
  dismissBtw(String(getRouterParam(event, 'id')), typeof id === 'string' ? id : undefined)
  return { ok: true }
})
