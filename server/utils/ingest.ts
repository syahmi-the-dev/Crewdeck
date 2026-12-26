import { adapterFor } from '../adapters'
import type { NormalisedEvent } from '../adapters/types'
import { applyEvent, isUsageCheck } from './reducer'

/** Normalise and apply one raw payload. Returns the applied event, or null if it was ignored or failed. */
export function ingestRaw(raw: Record<string, any>): NormalisedEvent | null {
  if (isUsageCheck(raw?.cwd)) return null
  try {
    const adapter = adapterFor(raw?._observer?.runtime)
    const ev = adapter.ingest(raw)
    if (!ev) return null
    applyEvent(ev)
    return ev
  } catch (err) {
    console.error('[observer] failed to apply event', raw?.hook_event_name, (err as Error).stack)
    return null
  }
}
