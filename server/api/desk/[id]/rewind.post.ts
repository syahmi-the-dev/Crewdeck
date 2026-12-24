// Rewind a New Chat to just before one of your messages: {ts, dryRun} lists the files that would change;
// {ts, files?, conversation?} restores the files and/or forks the conversation there (→ the new chat's id).
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const id = getRouterParam(event, 'id') ?? ''
  const body = await readBody<Record<string, unknown>>(event) ?? {}
  return rewindDesk(id, body)
})
