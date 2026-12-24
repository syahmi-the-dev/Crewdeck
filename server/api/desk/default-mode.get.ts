// New Chat's "Claude Code default" option: the permission mode Claude Code's settings give a folder (?cwd=).
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const cwd = String(getQuery(event).cwd ?? '').trim()
  return { mode: settingsMode(cwd) }
})
