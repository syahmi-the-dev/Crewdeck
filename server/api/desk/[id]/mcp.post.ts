// Turn one of a running Desk chat's MCP servers on or off, or reconnect it; answers the new list.
// On/off is saved by Claude Code for the chat's folder, like /mcp.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ name?: unknown, op?: unknown }>(event) ?? {}
  return deskMcp(String(getRouterParam(event, 'id')), body)
})
