// The complete request behind an open approval, not masked: what the person approves must be what runs (approvalInput.ts).
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  setHeader(event, 'Cache-Control', 'no-store')
  const row = useDb().prepare('SELECT request_id FROM approvals WHERE id = ? AND resolved_at IS NULL').get(Number(getRouterParam(event, 'id'))) as { request_id: string | null } | undefined
  const o = originalOf(row?.request_id ?? null)
  if (!o) throw createError({ statusCode: 404, statusMessage: NO_ORIGINAL })
  return { input: o.input, hash: o.hash }
})
