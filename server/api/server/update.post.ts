// Settings → Updates → Update (see server/utils/update.ts). Only from the dashboard's own page.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  return installUpdate((await readBody<{ commit?: unknown }>(event))?.commit)
})
