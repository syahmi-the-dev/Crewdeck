// What an open approval really asks for. The database keeps a masked, shortened copy (history); a person who approves has
// to see the whole request, so the original waits here, in memory only, until it is answered. The card reads it from
// GET /api/approvals/:id/input, and an approval counts only with the hash that came with it.
import { createHash } from 'node:crypto'

interface Original { input: Record<string, unknown>, hash: string, desk: boolean }
const originals = new Map<string, Original>()

export function keepOriginal(requestId: string, input: Record<string, unknown>, desk: boolean) {
  // Answered or timed out since: gone from here with the next request.
  const waits = useDb().prepare('SELECT 1 FROM approvals WHERE request_id = ? AND resolved_at IS NULL AND remote_until > ?')
  for (const id of originals.keys()) if (!waits.get(id, Date.now())) originals.delete(id)
  originals.set(requestId, { input, hash: createHash('sha256').update(JSON.stringify(input)).digest('hex'), desk })
}
export const originalOf = (requestId: string | null) => requestId ? originals.get(requestId) ?? null : null
export const dropOriginal = (requestId: string | null) => { if (requestId) originals.delete(requestId) }

// Of a shell command: said by Claude, or without effect on what runs, so a list need not show them. Another tool may do
// something with fields of the same name.
const ASIDE = new Set(['description', 'timeout'])
const SHELL = new Set(['Bash', 'PowerShell'])
const MAIN = new Set(['command', 'file_path', 'url', 'pattern', 'skill'])
/** The hash, when the one line a list shows is the complete request (one plain, short value, nothing masked or cut): then
 *  Approve once works from the list. Null: the card must be opened. */
export function quickHash(requestId: string | null, tool: string, summary: string | null): string | null {
  const o = originalOf(requestId)
  if (!o || !summary) return null
  const rest = Object.entries(o.input).filter(([k]) => !(SHELL.has(tool) && ASIDE.has(k)))
  const [name, value] = rest[0] ?? []
  return rest.length === 1 && MAIN.has(name!) && value === summary && summary.length <= 200 && /^[\x20-\x7E]+$/.test(summary) ? o.hash : null
}
export const NO_ORIGINAL = 'Crewdeck was restarted since this was asked and can no longer show all of it. Approve it in Claude Code, or deny it here.'
