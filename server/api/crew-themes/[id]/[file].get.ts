import { readFile } from 'node:fs/promises'

// A theme's model or sound. The address carries its version (?v=), so it may be kept.
const TYPES: Record<string, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav' }
export default defineEventHandler(async (event) => {
  requireDashboardRead(event)
  const file = crewThemeFile(getRouterParam(event, 'id', { decode: true }) ?? '', getRouterParam(event, 'file', { decode: true }) ?? '')
  setHeader(event, 'Content-Type', TYPES[file.split('.').pop()!] ?? 'model/gltf-binary')
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  // Opened on its own it is only a file: no script, no access to the dashboard, and no other site may use it.
  setHeader(event, 'Content-Security-Policy', "sandbox; default-src 'none'")
  setHeader(event, 'Cross-Origin-Resource-Policy', 'same-origin')
  setHeader(event, 'Cache-Control', 'private, max-age=86400')
  return readFile(file)
})
