// Settings → Alerts → Send a test notification.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  if (process.platform !== 'win32' && !isMac) throw createError({ statusCode: 501, statusMessage: 'Notifications from the server work on Windows and macOS only' })
  showToast({ tag: 'test', title: 'Crewdeck', body: 'Notifications work. Sessions that need you will show up like this.', url: `http://localhost:${process.env.PORT || 4317}/` })
  return { ok: true }
})
