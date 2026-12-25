// The code panel opens a file the chat named without its folder: ?root=<the session's folder>&ref=<as written> → {path} or null.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const q = getQuery(event)
  const path = findNamed(q.root, q.ref)
  return path ? { path } : null
})
