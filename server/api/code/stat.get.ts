// The code panel checks whether the open file changed on disk (Claude editing it): ?path= → {mtime, size, hash} or null.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return codeStat(codePath(getQuery(event).path))
})
