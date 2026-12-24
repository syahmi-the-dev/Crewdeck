// "Is this really Crewdeck?" The hook asks before it sends its token or an event, the launcher before it sends the
// dashboard key: the answer proves that this server holds the same secret, without telling it.
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const nonce = String(getQuery(event).nonce ?? '')
  const ok = /^[0-9a-f]{32,64}$/.test(nonce)
  const proof = (secret: string | undefined, who: string) => ok && secret ? hmac(secret, `${who}:${nonce}`) : null
  return { ok: true, name: 'Crewdeck', hook: proof(process.env.OBSERVER_TOKEN, 'hook'), dashboard: proof(process.env.OBSERVER_DASHBOARD_KEY, 'dashboard') }
})
