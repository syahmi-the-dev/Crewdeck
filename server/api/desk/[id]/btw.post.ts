// /btw in a New Chat: a side question answered from the chat's context while Claude keeps working.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ question?: unknown }>(event)
  return { id: askBtw(String(getRouterParam(event, 'id')), body?.question) }
})
