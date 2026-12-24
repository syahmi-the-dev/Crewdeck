import { readFile } from 'node:fs/promises'

// A theme's model. The address carries its version (?v=), so it may be kept.
export default defineEventHandler(async (event) => {
  requireDashboardRead(event)
  const file = crewThemeFile(getRouterParam(event, 'id', { decode: true }) ?? '', getRouterParam(event, 'file', { decode: true }) ?? '')
  setHeader(event, 'Content-Type', 'model/gltf-binary')
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'Cache-Control', 'private, max-age=86400')
  return readFile(file)
})
