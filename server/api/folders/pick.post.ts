// "Choose folder…" in Projects → Add project and New Chat: opens the Windows folder dialog on this machine.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const { from } = await readBody<{ from?: unknown }>(event).catch(() => ({})) ?? {}
  return { path: await pickFolder(from) }
})
