// Settings → Alerts → Send a test notification.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  if (process.platform !== 'win32' && !isMac) throw createError({ statusCode: 501, statusMessage: 'Notifications from the server work on Windows and macOS only' })
  await testToast()
  return { ok: true }
})
