// The preview URL of a file (code panel): `root` = the session's folder, so the mockup's links can reach its siblings.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const q = getQuery(event)
  const path = codePath(q.path)
  const root = q.root ? codePath(q.root) : null
  return { url: previewUrl(path, root) }
})
