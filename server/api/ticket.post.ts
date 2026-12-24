// The launcher asks for a ticket (dashboardKey.ts) to open the window with. Only with the key itself, never from a page.
export default defineEventHandler((event) => {
  if (!hasKeyHeader(event)) throw createError({ statusCode: 403, statusMessage: 'Only Crewdeck’s launcher can ask for this' })
  return { ticket: newTicket() }
})
