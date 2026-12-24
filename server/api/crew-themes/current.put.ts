// Which characters the Crew shows: { captain?, bolt? } (main agents, subagents), '' = the robots.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  return setCrewTheme(await readBody(event) ?? {})
})
