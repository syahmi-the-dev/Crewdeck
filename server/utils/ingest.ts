import { adapterFor } from '../adapters'
import type { NormalisedEvent } from '../adapters/types'
import { applyEvent } from './reducer'

/** Normalise and apply one raw payload. Returns the applied event, or null if it was ignored or failed. */
export function ingestRaw(raw: Record<string, any>): NormalisedEvent | null {
  // Our own plan-usage check (`hook.mjs --limits`) runs Claude Code in this folder: not a chat of the user's.
  if (/[\\/]the-observer-limits[\\/]?$/.test(String(raw?.cwd ?? ''))) return null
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
