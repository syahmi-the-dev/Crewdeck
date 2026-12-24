export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  return removeCrewTheme(getRouterParam(event, 'id', { decode: true }) ?? '')
})
