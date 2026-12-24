// Rename a session (`{title}`; empty goes back to Claude Code's own title). A running New Chat is told too, so the
// name is in its transcript like /rename's.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ title?: unknown }>(event) ?? {}
  await renameDesk(String(getRouterParam(event, 'id')), body.title ?? '')
  return { ok: true }
})
