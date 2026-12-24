// Projects → Add project (and New Chat for a folder not seen before, after the user allowed it): a folder becomes a
// project, so it is offered in New Chat. `title` is the name shown instead of the folder name.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ path?: unknown, title?: unknown }>(event) ?? {}
  const path = folderArg(body.path)
  const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : null
  return addProject(path, title)
})
