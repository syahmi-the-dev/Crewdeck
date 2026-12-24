// Approve, deny or answer (AskUserQuestion) a waiting permission request from the dashboard.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const id = Number(getRouterParam(event, 'id'))
  const body = await readBody<{ behavior?: string, answers?: unknown, message?: unknown }>(event) ?? {}
  const { behavior } = body
  if (!Number.isInteger(id) || (behavior !== 'allow' && behavior !== 'deny')) {
    throw createError({ statusCode: 400, statusMessage: 'Expected an approval id and behavior "allow" or "deny"' })
  }
  const data: { answers?: Record<string, string>, message?: string } = {}
  if (body.answers != null) {
    const entries = typeof body.answers === 'object' && !Array.isArray(body.answers) ? Object.entries(body.answers as object) : []
    if (behavior !== 'allow' || !entries.length || entries.length > 4 || entries.some(([k, v]) => typeof v !== 'string' || !v.trim() || k.length > 2000 || v.length > 4000)) {
      throw createError({ statusCode: 400, statusMessage: 'answers must map each question to a non-empty answer' })
    }
    data.answers = Object.fromEntries(entries) as Record<string, string>
  }
  if (body.message != null) {
    if (behavior !== 'deny' || typeof body.message !== 'string' || body.message.length > 4000) {
      throw createError({ statusCode: 400, statusMessage: 'message is a deny reason of up to 4000 characters' })
    }
    if (body.message.trim()) data.message = body.message.trim()
  }
  const requestId = (useDb().prepare('SELECT request_id FROM approvals WHERE id = ?').get(id) as { request_id: string | null } | undefined)?.request_id ?? null
  if (!decideApproval(id, behavior, data)) {
    throw createError({ statusCode: 409, statusMessage: 'This request is no longer waiting for a decision' })
  }
  // A Desk chat waits on stdio, not on a hook: answer it now.
  decideDesk(requestId, behavior, data)
  return { ok: true }
})
