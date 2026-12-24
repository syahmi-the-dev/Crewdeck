// New Chat's "/" picker: the slash commands and skills Claude Code offers in a folder, before the chat starts.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return probeCommands(getQuery(event).cwd)
})
