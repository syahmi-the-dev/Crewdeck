// A file from a preview folder (see server/utils/preview.ts). Loopback Host only (blocks DNS rebinding); the token in
// the path is the permission. Sandboxed (opaque origin) except PDF; never cached, so a reload shows Claude's edits.
import { createReadStream, statSync } from 'node:fs'

export default defineEventHandler((event) => {
  const hostname = (getHeader(event, 'host') ?? '').replace(/:\d+$/, '')
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw createError({ statusCode: 403, statusMessage: 'Only on localhost' })
  const token = getRouterParam(event, 'token') ?? ''
  const rest = getRouterParam(event, 'path', { decode: true }) ?? ''
  const file = previewFile(token, rest)
  if (!file) throw createError({ statusCode: 404, statusMessage: 'Not found (the preview link is from an earlier server run: reopen the file)' })
  let size = 0
  try {
    const st = statSync(file)
    if (!st.isFile()) throw new Error('not a file')
    size = st.size
  } catch {
    throw createError({ statusCode: 404, statusMessage: 'File not found' })
  }
  const type = PREVIEW_TYPES[file.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream'
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'Cache-Control', 'no-store')
  if (type !== 'application/pdf') setHeader(event, 'Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads')
  setHeader(event, 'Content-Type', type)
  setHeader(event, 'Accept-Ranges', 'bytes')

  const m = /^bytes=(\d*)-(\d*)$/.exec(getHeader(event, 'range') ?? '')
  if (m && (m[1] || m[2]) && size) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    if (start > end) {
      setResponseStatus(event, 416)
      setHeader(event, 'Content-Range', `bytes */${size}`)
      return ''
    }
    setResponseStatus(event, 206)
    setHeader(event, 'Content-Range', `bytes ${start}-${end}/${size}`)
    setHeader(event, 'Content-Length', end - start + 1)
    return sendStream(event, createReadStream(file, { start, end }))
  }
  setHeader(event, 'Content-Length', size)
  return sendStream(event, createReadStream(file))
})
