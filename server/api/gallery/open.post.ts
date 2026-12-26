// Gallery: open a document in its app (Word, Excel, PowerPoint, the PDF viewer, Blender), or show it in Explorer / Finder.
// Only document and 3D types (Blender doesn't run a .blend's scripts unless its Auto Run setting is on): opening anything else this way could run it. The path goes in as one argv entry (no shell).
import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { dirname } from 'node:path'
import { previewKind } from '#shared/types'

export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const body = await readBody<{ path?: string, reveal?: boolean }>(event)
  const path = codePath(body?.path)
  try { if (!statSync(path).isFile()) throw new Error('') } catch { throw createError({ statusCode: 404, statusMessage: 'File not found' }) }
  const kind = previewKind(path)
  if (!body?.reveal && !['office', 'pdf', 'model', 'scene'].includes(kind ?? '')) throw createError({ statusCode: 400, statusMessage: 'Only documents and 3D files are opened in their app' })
  if (isMac) { await macOpen(body?.reveal ? ['-R', path] : [path]); return { ok: true } }
  // Linux has no common "show this file selected": the folder opens instead.
  if (isLinux) { await xdgOpen(body?.reveal ? dirname(path) : path); return { ok: true } }
  // Explorer parses its own command line ("/select," then a quoted path); a Windows path can't contain a quote.
  if (path.includes('"')) throw createError({ statusCode: 400, statusMessage: 'Bad path' })
  const args = body?.reveal ? [`/select,"${path}"`] : [`"${path}"`]
  await new Promise<void>((resolve, reject) => {
    const child = spawn('explorer.exe', args, { detached: true, stdio: 'ignore', windowsHide: false, windowsVerbatimArguments: true })
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve() })
  })
  return { ok: true }
})
