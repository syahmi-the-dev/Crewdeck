// Settings → General → Open in my browser: Crewdeck itself in the default browser, signed in with a ticket.
export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const ticket = newTicket()
  await openInBrowser(`http://${getHeader(event, 'host')}/${ticket ? `?ticket=${ticket}` : ''}`)
  return { ok: true }
})
