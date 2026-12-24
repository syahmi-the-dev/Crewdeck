// /resume in a New Chat, or "Continue in New Chat": go on with an earlier session (`{target}`, any source) as a New
// Chat (`claude --resume`). `from`: the chat /resume was typed in, closed first. Answers `{id}` (the session to show).
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ target?: unknown, from?: unknown }>(event) ?? {}
  return { id: continueDesk(body.target, body.from) }
})
