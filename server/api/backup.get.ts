// Settings → Data → Backup: the last copy, and where copies go when no folder is chosen.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  return backupState()
})
