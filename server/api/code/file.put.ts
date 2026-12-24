// The code panel saves a file: {path, content, hash, eol, bom, force?}. Refused if it changed on disk since it was
// opened (409), unless force. Changes files on this machine, so only the dashboard's own page may call it.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const b = await readBody<Record<string, unknown>>(event) ?? {}
  return writeCode(codePath(b.path), b.content, b.hash, { eol: b.eol, bom: b.bom, force: b.force === true })
})
