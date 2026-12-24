// Stop one background subagent of a running Desk chat ({taskId} = its agent id); the turn goes on.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const { taskId } = await readBody<{ taskId?: unknown }>(event) ?? {}
  await stopDeskTask(String(getRouterParam(event, 'id')), taskId)
  return { ok: true }
})
