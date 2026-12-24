// A running Desk chat's MCP servers and their status, as its Claude Code reports them.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return deskMcp(String(getRouterParam(event, 'id')))
})
