// Registry of runtime adapters. Crewdeck is Claude Code only; the boundary stays so payload mapping
// lives in one place (server/adapters/claude-code).
import type { RuntimeAdapter } from './types'
import { claudeCode } from './claude-code'

export const adapters: Record<string, RuntimeAdapter> = {
  [claudeCode.id]: claudeCode
}

export function adapterFor(runtime: string | null | undefined): RuntimeAdapter {
  return adapters[runtime ?? ''] ?? claudeCode
}
