export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return crewThemes()
})
