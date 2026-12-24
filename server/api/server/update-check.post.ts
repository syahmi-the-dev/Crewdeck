// Settings → Updates → Check now: a git fetch in Crewdeck's folder, then the same state as GET /api/server/restart.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  await checkForUpdate()
  return restartState()
})
