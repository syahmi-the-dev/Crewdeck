import type { H3Event } from 'h3'

/** Only the hook needs the token. Pages are served on 127.0.0.1 to one user. */
export function requireHookToken(event: H3Event) {
  const expected = process.env.OBSERVER_TOKEN
  if (!expected) return
  const got = getHeader(event, 'x-observer-token')
  if (got !== expected) throw createError({ statusCode: 401, statusMessage: 'Bad or missing x-observer-token' })
}

/** For reading files on this machine (attachments): a loopback Host (blocks DNS rebinding) and, when the browser
 *  says where the request comes from, Crewdeck's own page (another website can't embed or fetch them). */
export function requireDashboardRead(event: H3Event) {
  const hostname = (getHeader(event, 'host') ?? '').replace(/:\d+$/, '')
  const site = getHeader(event, 'sec-fetch-site')
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname) || (site && site !== 'same-origin' && site !== 'none')) {
    throw createError({ statusCode: 403, statusMessage: 'Only Crewdeck page on localhost can open this' })
  }
}

/** For actions that change what Claude does (approve/deny): only Crewdeck's own page may call.
 *  Blocks other websites (cross-site POST: Origin differs) and DNS rebinding (Host not a loopback name). */
export function requireDashboardOrigin(event: H3Event) {
  const host = getHeader(event, 'host') ?? ''
  const hostname = host.replace(/:\d+$/, '')
  const origin = getHeader(event, 'origin')
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  if (!loopback || !origin || origin !== `http://${host}`) {
    throw createError({ statusCode: 403, statusMessage: 'Only Crewdeck page on localhost can do this' })
  }
}
