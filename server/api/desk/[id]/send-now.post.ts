// A waiting message is read at once: the shell command Claude waits on goes on in the background.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  sendNowDesk(String(getRouterParam(event, 'id')))
  return { ok: true }
})
