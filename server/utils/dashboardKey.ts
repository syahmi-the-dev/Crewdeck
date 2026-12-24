// Who may open the dashboard (ADR 0034). Being on this computer is not enough: another program or another person signed
// in here can reach 127.0.0.1 too. The launcher keeps a random key in the data folder and gives it to the server
// (OBSERVER_DASHBOARD_KEY); a browser gets a cookie made from it, in exchange for a ticket that works once. Without the
// variable (npm run dev, the tests, a bare server) nothing is asked.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'

const key = () => process.env.OBSERVER_DASHBOARD_KEY || ''
export const hmac = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex')
export const sameText = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

// Cookies are shared by every port of a host name, so the port is in the name and the value is not the key itself.
const cookieName = () => `crewdeck_${process.env.PORT || 4317}`
const cookieValue = () => hmac(key(), 'cookie')

const tickets = new Map<string, number>() // ticket → valid until
/** Something to put in an address that opens the dashboard: works once. '' when no key is in use. */
export function newTicket(ms = 60_000): string {
  if (!key()) return ''
  const now = Date.now()
  for (const [t, until] of tickets) if (until < now) tickets.delete(t)
  const t = randomBytes(24).toString('hex')
  tickets.set(t, now + ms)
  return t
}
function useTicket(t: string): boolean {
  const until = tickets.get(t)
  tickets.delete(t)
  return !!until && until > Date.now()
}

/** The launcher, which reads the key from its file. */
export const hasKeyHeader = (event: H3Event) => !!key() && sameText(getHeader(event, 'x-crewdeck-key') ?? '', key())

// Asked by the hook with its own token, by an <iframe> with the token in its path, or nothing private.
const OPEN = [/^\/_nuxt\//, /^\/favicon\.svg$/, /^\/api\/_nuxt_icon\//, /^\/preview\//, /^\/api\/hello$/,
  /^\/__nuxt_error/] // the last: how the server itself draws an error page
const HOOK = ['POST /api/events', 'POST /api/limits', 'GET /api/approvals/decision', 'POST /api/replies/wait', 'GET /api/replies/next']

/** Lets the request through, sends a new browser on with its cookie, or refuses. */
export function checkDashboardKey(event: H3Event) {
  if (!key()) return
  // The path as the router sees it, not resolved: "/api/files/../../preview/x" is a file request, not a preview.
  const [path = '/', query = ''] = event.path.split(/\?(.*)/s)
  if (OPEN.some(r => r.test(path)) || HOOK.includes(`${event.method} ${path}`) || hasKeyHeader(event)) return
  const known = sameText(getCookie(event, cookieName()) ?? '', cookieValue())
  const page = event.method === 'GET' && !path.startsWith('/api/')
  const params = new URLSearchParams(query)
  const ticket = page ? params.get('ticket') : null
  if (ticket !== null) {
    requireDashboardRead(event, true)
    if (useTicket(ticket) || known) {
      setCookie(event, cookieName(), cookieValue(), { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 30 * 86400 })
      params.delete('ticket')
      // One leading slash only: "//host" would lead to another site.
      return sendRedirect(event, path.replace(/^[\\/]+/, '/') + (params.size ? `?${params}` : ''), 302)
    }
  }
  if (known) return
  if (!page) throw createError({ statusCode: 401, statusMessage: 'Open Crewdeck from its own window' })
  setResponseStatus(event, 401)
  setHeader(event, 'content-type', 'text/html; charset=utf-8')
  return '<!doctype html><html lang="en"><meta charset="utf-8"><title>Crewdeck</title><body style="font:16px system-ui;max-width:34rem;margin:15vh auto;padding:0 1rem">'
    + '<h1 style="font-size:1.25rem">This browser is not signed in to Crewdeck</h1><p>Open Crewdeck with its shortcut or start file. To use it in this browser as well, choose Settings → General → <b>Open in my browser</b> in Crewdeck’s own window.</p>'
}
