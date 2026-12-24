// Settings → Claude Code → Skill usage (read-only): loaded skills with uses in the last `days` days and a token estimate.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return skillUsage(getQuery(event).days)
})
