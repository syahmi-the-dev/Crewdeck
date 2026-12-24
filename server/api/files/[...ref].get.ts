// Serves an attachment for the conversation view, read-only, with byte ranges so video can seek.
import { createReadStream, statSync } from 'node:fs'

const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  avif: 'image/avif', svg: 'image/svg+xml', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime',
  webm: 'video/webm', ogv: 'video/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg',
  oga: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', pdf: 'application/pdf'
}

export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const ref = getRouterParam(event, 'ref', { decode: true }) ?? ''
  const file = attachmentPath(ref)
  let size = 0
  try {
    const st = statSync(file!)
    if (!st.isFile()) throw new Error('not a file')
    size = st.size
  } catch {
    throw createError({ statusCode: 404, statusMessage: 'File not found (it may have been removed)' })
  }
  const name = ref.split('/')[2]!
  const type = TYPES[name.split('.').pop()!.toLowerCase()]
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'Cache-Control', 'private, max-age=3600')
  // Not our files: an SVG opened from here must not run script on the dashboard's origin. (Chrome refuses to show
  // a PDF under a sandbox policy; its viewer runs apart from the page anyway.)
  if (type !== 'application/pdf') setHeader(event, 'Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'")
  setHeader(event, 'Content-Type', type ?? 'application/octet-stream')
  if (!type) setHeader(event, 'Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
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
    return sendStream(event, createReadStream(file!, { start, end }))
  }
  setHeader(event, 'Content-Length', size)
  return sendStream(event, createReadStream(file!))
})
