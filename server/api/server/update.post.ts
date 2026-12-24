// Settings → Updates → Update (see server/utils/update.ts). Only from the dashboard's own page.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  return installUpdate()
})
