// Stop what a Desk chat is doing now (Esc in Claude Code); the chat stays open.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  interruptDesk(String(getRouterParam(event, 'id')))
  return { ok: true }
})
