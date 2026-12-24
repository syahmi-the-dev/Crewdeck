// Code panel → Git: one file's combined diff over the selection, as the whole file with each line marked add/del.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const q = getQuery(event)
  return gitDiff(q.root, q.from, q.to, q.path, q.oldPath)
})
