// Settings → Rebuild and restart (see server/utils/restart.ts). Only from the dashboard's own page.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  return rebuildAndRestart()
})
