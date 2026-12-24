// New Chat: start Claude Code in a folder with a first prompt. Returns the new session's id at once; the session
// itself appears on the board when its SessionStart hook arrives (a second or two). `attachments` as in [id]/send.post.ts.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<Record<string, unknown>>(event) ?? {}
  // "Own git worktree": the folder must be in a git repository (Claude Code puts the worktree under its root).
  let worktreeRoot: string | null = null
  if (body.worktree === true) {
    worktreeRoot = await gitToplevel(String(body.cwd ?? ''))
    if (!worktreeRoot) throw createError({ statusCode: 400, statusMessage: 'Not a git repository: a worktree needs one' })
  }
  return { id: startDesk({ ...body, prompt: withAttachedFiles(body.prompt, body.attachments), worktreeRoot }) }
})
