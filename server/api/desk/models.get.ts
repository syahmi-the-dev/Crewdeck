// The model pickers (New Chat, a Desk chat's panel): Claude Code's models with their version, e.g. "Opus 5.5".
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return deskModels()
})
