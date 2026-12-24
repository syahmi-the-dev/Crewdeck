// A Stop hook (--wake, asyncRewake) registers to wait for a reply typed in the dashboard.
// waitMs 0 = reply from the browser is off: the hook exits at once.
export default defineEventHandler(async (event) => {
  requireHookToken(event)
  const body = await readBody<{ session_id?: unknown, rid?: unknown }>(event) ?? {}
  const sid = typeof body.session_id === 'string' ? body.session_id : ''
  const rid = typeof body.rid === 'string' ? body.rid : ''
  if (!getSettings().replyFromBrowser || !sid || !rid) return { waitMs: 0 }
  const waitMs = 3_600_000
  // A newer waiter replaces an older one, which then sees "gone" and exits.
  // A reply queued during the turn stays and is picked up on the first poll.
  const r = useDb().prepare('UPDATE sessions SET reply_waiter = ?, reply_until = ? WHERE id = ? AND ended_at IS NULL')
    .run(rid, Date.now() + waitMs, sid)
  if (!r.changes) return { waitMs: 0 }
  publishSession(sid)
  return { waitMs }
})
