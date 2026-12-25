// Session panel → Raw events: the masked hook payload of one event (`null` when it is no longer kept).
export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const row = useDb().prepare('SELECT payload FROM event_raw WHERE event_id = ?').get(Number(getRouterParam(event, 'id'))) as { payload: string } | undefined
  if (!row) return { payload: null }
  try {
    return { payload: JSON.parse(row.payload) }
  } catch {
    return { payload: row.payload } // cut at 8000 characters
  }
})
