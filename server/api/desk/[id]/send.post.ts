// A prompt for a Desk chat: a real user turn (Claude queues it if a turn is running). Slash commands and skills
// work as typed. `attachments`: refs from POST /api/attachments, handed over as paths Claude opens with Read.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ text?: unknown, attachments?: unknown }>(event) ?? {}
  const out = withAttachedFiles(body.text, body.attachments)
  if (!out || (typeof body.text === 'string' && body.text.trim().length > 100_000)) throw createError({ statusCode: 400, statusMessage: 'text is a message of 1 to 100000 characters' })
  sendDesk(String(getRouterParam(event, 'id')), out)
  return { ok: true }
})
