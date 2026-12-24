import type { LimitWindow, PlanLimits } from '#shared/types'

// The latest plan usage reading (settings row `limits`) and the dashboard's Refresh request. The container can't run
// Claude Code, so Refresh is handed to the next Claude Code hook event, whose hook starts `hook.mjs --limits`.
let wantedAt = 0

export function readLimits(): PlanLimits | null {
  const row = useDb().prepare('SELECT value FROM settings WHERE key = ?').get('limits') as { value: string } | undefined
  try {
    const v = row ? JSON.parse(row.value) : null
    return v ? { models: [], ...v } : null
  } catch {
    return null
  }
}

/** A status line repeats what its own session saw at its last reply, so an idle terminal can send an old reading, lower or
 *  (after a free limit reset, which keeps the window's end) higher than the real one. So a window read from the usage
 *  endpoint (`exact`) stands until it ends; else keep the stored one when the new one is lower or from an earlier window. */
export function mergeStatusLimits(prev: PlanLimits | null, next: PlanLimits): PlanLimits {
  if (!prev) return next
  const newer = (a: LimitWindow | null, b: LimitWindow | null) => {
    if (!a || !b) return b ?? a
    if (a.exact && a.resetsAt > next.at) return a
    const shift = b.resetsAt - a.resetsAt
    if (Math.abs(shift) > 3600_000) return shift > 0 ? b : a
    return b.usedPct > a.usedPct ? b : a
  }
  const fiveHour = newer(prev.fiveHour, next.fiveHour)
  const sevenDay = newer(prev.sevenDay, next.sevenDay)
  const changed = fiveHour !== prev.fiveHour || sevenDay !== prev.sevenDay
  return { fiveHour, sevenDay, models: prev.models, at: changed ? next.at : prev.at }
}

/** The windows that have just reached `percent`: below it (or in an earlier window) at the last reading. */
export function limitsReached(prev: PlanLimits | null, next: PlanLimits, percent: number, now = Date.now()) {
  if (!percent) return []
  const list = (l: PlanLimits | null) => [{ name: '5h', w: l?.fiveHour }, { name: 'week', w: l?.sevenDay }, ...(l?.models ?? []).map(m => ({ name: m.name, w: m as LimitWindow }))]
  const before = new Map(list(prev).map(x => [x.name, x.w]))
  return list(next).flatMap(({ name, w }) => {
    if (!w || w.usedPct < percent || w.resetsAt <= now) return []
    const b = before.get(name)
    return b && b.usedPct >= percent && w.resetsAt - b.resetsAt < 3600_000 ? [] : [{ name, usedPct: w.usedPct, resetsAt: w.resetsAt }]
  })
}

export function writeLimits(limits: PlanLimits) {
  warnLimits(limitsReached(readLimits(), limits, getSettings().usageWarnPercent))
  useDb().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run('limits', JSON.stringify(limits))
}

export function requestLimits() {
  wantedAt = Date.now()
}

/** True once per Refresh press, while it is less than 10 minutes old. */
export function takeLimitsRequest(): boolean {
  const wanted = wantedAt > 0 && Date.now() - wantedAt < 600_000
  wantedAt = 0
  return wanted
}
