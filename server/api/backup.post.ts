// Settings → Data → Back up now. Answers when the copy is made, or with `error`.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  return backupNow()
})
