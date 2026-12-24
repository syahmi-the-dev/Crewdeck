import type { LimitWindow, PlanLimits } from '#shared/types'

// Plan usage limits from the hook: the status line after each reply (hook.mjs --status: 5-hour and weekly windows) or
// hook.mjs --limits (the same plus per-model weekly windows such as Fable). Only --limits sends `models`: it asks the
// usage endpoint, so it replaces the stored reading; a status line's may be old and is merged (mergeStatusLimits).
export default defineEventHandler(async (event) => {
  requireHookToken(event)
  const r = (await readBody(event))?.rate_limits ?? {}
  const exact = Array.isArray(r.models)
  const pick = (w: any): LimitWindow | null => {
    const used = Number(w?.used_percentage)
    const resets = Number(w?.resets_at)
    return Number.isFinite(used) && Number.isFinite(resets) ? { usedPct: Math.max(0, used), resetsAt: resets * 1000, ...(exact ? { exact } : {}) } : null
  }
  const models = exact
    ? r.models.flatMap((m: any) => {
      const w = pick(m)
      return w && typeof m.name === 'string' && m.name ? [{ name: m.name.slice(0, 40), ...w }] : []
    }).slice(0, 8)
    : []
  const limits: PlanLimits = { fiveHour: pick(r.five_hour), sevenDay: pick(r.seven_day), models, at: Date.now() }
  if (!limits.fiveHour && !limits.sevenDay && !models.length) return { ok: true, stored: false }
  writeLimits(exact ? limits : mergeStatusLimits(readLimits(), limits))
  return { ok: true, stored: true }
})
