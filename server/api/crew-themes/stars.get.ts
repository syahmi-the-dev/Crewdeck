// { "<owner/name>": stars } of the listed and the installed Crew themes. Asked for only when the Crew theme window opens.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return crewStars()
})
