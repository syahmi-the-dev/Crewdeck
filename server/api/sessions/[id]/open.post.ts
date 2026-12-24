// "Jump to session": open the session's folder in the IDE or a terminal on this machine, or resume it in a terminal.
// It starts programs on the host, so only the dashboard page may call it.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const { target } = await readBody<{ target?: unknown }>(event).catch(() => ({})) ?? {}
  return openSessionOnHost(id, target)
})
