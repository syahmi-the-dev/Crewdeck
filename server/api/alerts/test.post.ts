// Settings → Alerts → Send a test notification.
export default defineEventHandler((event) => {
  requireDashboardOrigin(event)
  if (process.platform !== 'win32') throw createError({ statusCode: 501, statusMessage: 'Windows notifications work on Windows only' })
  showToast({ tag: 'test', title: 'Crewdeck', body: 'Notifications work. Sessions that need you will show up like this.', url: `http://localhost:${process.env.PORT || 4317}/` })
  return { ok: true }
})
