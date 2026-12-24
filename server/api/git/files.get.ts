// Code panel → Git: files changed across ?from (oldest selected) … ?to (newest, or "worktree"), as one combined diff.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const q = getQuery(event)
  return gitFiles(q.root, q.from, q.to)
})
