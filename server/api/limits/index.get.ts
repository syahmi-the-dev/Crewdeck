import type { PlanLimits } from '#shared/types'

// The latest plan usage reading (see limits.post.ts), or null before the first one.
export default defineEventHandler((event): PlanLimits | null => {
  requireDashboardRead(event)
  return readLimits()
})
