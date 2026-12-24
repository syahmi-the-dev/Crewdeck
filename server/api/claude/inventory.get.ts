// Settings → Claude Code: plugins, skills, agents, MCP servers and hooks Claude Code loads in a folder (read-only).
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const q = getQuery(event)
  return claudeInventory(q.cwd, q.fresh === '1')
})
