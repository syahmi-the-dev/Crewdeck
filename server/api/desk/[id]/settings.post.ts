// Switch a running Desk chat's model, effort, Ultracode and/or permission mode; the next turn uses them.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const id = String(getRouterParam(event, 'id'))
  const { model, mode, effort, ultracode } = await readBody<{ model?: unknown, mode?: unknown, effort?: unknown, ultracode?: unknown }>(event) ?? {}
  if (model == null && mode == null && effort == null && ultracode == null) throw createError({ statusCode: 400, statusMessage: 'Give a model, an effort or a mode' })
  if (model != null) setDesk(id, 'model', model)
  if (effort != null) setDesk(id, 'effort', effort)
  if (ultracode != null) setUltracode(id, ultracode)
  if (mode != null) setDesk(id, 'mode', mode)
  return { ok: true }
})
