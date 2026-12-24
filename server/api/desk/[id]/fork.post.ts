// Fork any session at one of Claude's replies: `{at}` = that reply's transcript line (uuid). Starts a New Chat that
// knows the conversation up to and including it; the session itself is left as it is. Answers `{id}` (the new chat).
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ at?: unknown }>(event) ?? {}
  return { id: forkDesk(getRouterParam(event, 'id') ?? '', body.at) }
})
