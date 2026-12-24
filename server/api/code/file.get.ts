// The code panel opens a file: ?path=<absolute path> → its text, hash (for safe saving), line ending and BOM.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return readCode(codePath(getQuery(event).path))
})
