// A picture Claude saw in a tool's result (a render it read, a screenshot): ?tool=<tool call id>&n=<0…>. Read from the
// transcript on demand, so it is the picture of that moment even when the file was overwritten since.
import { adapterFor } from '../../../adapters'

export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const id = getRouterParam(event, 'id')!
  const q = getQuery(event)
  const s = useDb().prepare('SELECT runtime, transcript_path FROM sessions WHERE id = ?').get(id) as { runtime: string, transcript_path: string | null } | undefined
  const picture = s ? adapterFor(s.runtime).readChatImage?.(s.transcript_path, String(q.tool ?? ''), Number(q.n) || 0) : null
  if (!picture) throw createError({ statusCode: 404, statusMessage: 'Picture not found (its transcript may have been removed)' })
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'Content-Security-Policy', "sandbox; default-src 'none'")
  setHeader(event, 'Cache-Control', 'private, max-age=3600')
  setHeader(event, 'Content-Type', picture.type)
  return picture.data
})
