// { repo } from the list or a GitHub address, or { folder } on this computer. 422 + data.problems: what is wrong with it.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  return installCrewTheme(await readBody(event) ?? {})
})
