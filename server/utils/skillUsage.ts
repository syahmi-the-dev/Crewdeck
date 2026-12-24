// Settings → Claude Code → Skill usage: which loaded skills are used. Loaded = the skill listings in the newest sessions'
// transcripts; used = `Skill` tool calls plus `/name` typed as a message start. Read-only; nothing here touches Claude Code's config.
import type { SkillUsage, SkillUsageReport } from '#shared/types'
import { adapterFor } from '../adapters'

const SESSIONS_LOOKED_AT = 8

/** "plugin:name" and "name" are the same skill for counting. */
const bare = (n: string) => n.replace(/^\//, '').split(':').pop()!.toLowerCase()

export function skillUsage(daysIn: unknown): SkillUsageReport {
  const days = Math.min(365, Math.max(1, Math.floor(Number(daysIn)) || 30))
  const since = Date.now() - days * 86_400_000
  const db = useDb()
  const adapter = adapterFor('claude-code')

  // Loaded: union of the newest sessions' listings (oldest first, so the newest description wins).
  const sessions = db.prepare(`SELECT transcript_path FROM sessions WHERE transcript_path IS NOT NULL AND transcript_path NOT LIKE '%claude-limits%'
    AND transcript_path NOT LIKE '%the-observer-limits%' ORDER BY last_event_at DESC LIMIT ?`).all(SESSIONS_LOOKED_AT * 3) as { transcript_path: string }[]
  const loaded = new Map<string, string>()
  let seen = 0
  for (const s of sessions.reverse().slice(-SESSIONS_LOOKED_AT * 3)) {
    const list = adapter.readSkills?.(s.transcript_path) ?? []
    if (!list.length) continue
    seen++
    for (const k of list) loaded.set(k.name, k.description)
  }

  const uses = new Map<string, { count: number, last: number }>()
  const add = (name: string, ts: number) => {
    const k = bare(name)
    const u = uses.get(k) ?? { count: 0, last: 0 }
    u.count++
    u.last = Math.max(u.last, ts)
    uses.set(k, u)
  }
  for (const r of db.prepare(`SELECT input_summary, started_at FROM tool_calls WHERE tool_name = 'Skill' AND started_at >= ?`).all(since) as { input_summary: string | null, started_at: number }[]) {
    if (r.input_summary) add(r.input_summary, r.started_at)
  }
  for (const r of db.prepare(`SELECT text, ts FROM messages WHERE role = 'user' AND text LIKE '/%' AND ts >= ?`).all(since) as { text: string, ts: number }[]) {
    const m = /^\/([\w.:-]+)/.exec(r.text)
    if (m) add(m[1], r.ts)
  }

  const names = new Set(loaded.keys())
  const skills: SkillUsage[] = [...loaded].map(([name, description]) => {
    const u = uses.get(bare(name))
    return { name, description, loaded: true, uses: u?.count ?? 0, lastUsed: u?.last || null, tokens: Math.ceil(`- ${name}: ${description}`.length / 4) }
  })
  // Used but no longer in the newest listings (removed or renamed): shown so the counts add up.
  const loadedBare = new Set([...names].map(bare))
  for (const [k, u] of uses) {
    if (!loadedBare.has(k)) skills.push({ name: k, description: '', loaded: false, uses: u.count, lastUsed: u.last, tokens: 0 })
  }
  skills.sort((a, b) => Number(b.loaded) - Number(a.loaded) || a.uses - b.uses || b.tokens - a.tokens || a.name.localeCompare(b.name))
  const unused = skills.filter(s => s.loaded && !s.uses)
  return { days, asOf: Date.now(), sessionsRead: seen, skills, unusedCount: unused.length, unusedTokens: unused.reduce((n, s) => n + s.tokens, 0), loadedTokens: skills.reduce((n, s) => n + s.tokens, 0) }
}
