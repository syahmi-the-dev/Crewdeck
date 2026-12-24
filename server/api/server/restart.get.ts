// Settings → Rebuild and restart: whether it is offered (started by the launcher) and how far it is.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return restartState()
})
