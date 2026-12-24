// Reply to a session. Turn over: its waiting Stop hook wakes Claude with the text within ~2 s.
// Mid-turn: the reply is queued and the next Stop hook delivers it; more replies are appended.
// `attachments`: refs from POST /api/attachments, delivered as paths Claude opens with its Read tool.
import { existsSync } from 'node:fs'
import type { Attachment } from '#shared/types'
import { attachmentKind } from '#shared/types'

export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const body = await readBody<{ text?: unknown, attachments?: unknown }>(event) ?? {}
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  const refs = Array.isArray(body.attachments) ? body.attachments.filter((r): r is string => typeof r === 'string') : []
  if (refs.length > 10) throw createError({ statusCode: 400, statusMessage: 'Up to 10 files per reply' })
  const files: Attachment[] = refs.map((ref) => {
    const path = ref.startsWith('replies/') ? attachmentPath(ref) : null
    if (!path || !existsSync(path)) throw createError({ statusCode: 400, statusMessage: 'An attached file was not found; attach it again' })
    const name = ref.split('/')[2]!
    return { ref, name, kind: attachmentKind(name) }
  })
  if ((!text && !files.length) || text.length > 8000) throw createError({ statusCode: 400, statusMessage: 'text is a reply of 1 to 8000 characters' })
  const db = useDb()
  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Record<string, any> | undefined
  if (!s || !replyMode(s)) throw createError({ statusCode: 409, statusMessage: 'This session cannot take a reply now' })
  const add = text || (files.length === 1 ? 'See the attached file.' : 'See the attached files.')
  const next = s.reply_text ? `${s.reply_text}\n\n${add}` : add
  if (next.length > 8000) throw createError({ statusCode: 400, statusMessage: 'The queued replies would pass 8000 characters' })
  const allFiles = [...(s.reply_files ? JSON.parse(s.reply_files) as Attachment[] : []), ...files]
  // Held unmasked only until the hook picks it up; deliverReply then stores a masked copy.
  db.prepare('UPDATE sessions SET reply_text = ?, reply_files = ? WHERE id = ?').run(next, allFiles.length ? JSON.stringify(allFiles) : null, id)
  publishSession(id)
  return { ok: true, queued: replyMode(s) === 'queue' }
})
