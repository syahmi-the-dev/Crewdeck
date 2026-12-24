// Code panel → Git: is the folder a repository, its branch, newest commits (?limit, default 30) and uncommitted flag.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const q = getQuery(event)
  return gitLog(q.root, q.limit)
})
