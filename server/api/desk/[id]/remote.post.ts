// Remote Control on (`{enabled: true}`) or off for a running Desk chat, like /remote-control in Claude Code: the same
// session is then also in the Claude app and on claude.ai. Answers `{url}` (the session link, null when off).
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ enabled?: unknown }>(event) ?? {}
  return { url: await remoteDesk(String(getRouterParam(event, 'id')), body.enabled === true) }
})
