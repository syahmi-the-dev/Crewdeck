// Reads token usage from Claude Code transcript files (.jsonl).
// Only new bytes are read each time; the offset per file is stored in SQLite.
// Reads are triggered by hook events and a periodic sweep, not a file watcher.
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import type { UsageRecord, UsageTarget } from '../types'
import { useDb } from '../../utils/db'

const MAX_READ = 64 * 1024 * 1024

function norm(p: string) {
  return p.replace(/\\/g, '/').replace(/\/+$/, '')
}

/** Maps a host path from a hook payload to a path this process can read. */
export function toLocalPath(hostPath: string | null): string | null {
  if (!hostPath) return null
  const hostClaude = process.env.HOST_CLAUDE_DIR ? norm(process.env.HOST_CLAUDE_DIR) : ''
  const localProjects = process.env.CLAUDE_PROJECTS_DIR ? norm(process.env.CLAUDE_PROJECTS_DIR) : ''
  let p = norm(hostPath)
  if (p.startsWith('~/')) p = (hostClaude ? hostClaude.replace(/\/\.claude$/, '') : norm(homedir())) + p.slice(1)
  if (hostClaude && localProjects) {
    const prefix = `${hostClaude}/projects`
    if (p.toLowerCase().startsWith(prefix.toLowerCase())) return localProjects + p.slice(prefix.length)
  }
  return p
}

/** Path where Claude Code keeps a subagent's transcript, derived from the session transcript. */
export function subagentTranscriptPath(sessionTranscript: string | null, sessionId: string, agentId: string): string | null {
  if (!sessionTranscript) return null
  const p = norm(sessionTranscript)
  const dir = p.slice(0, p.lastIndexOf('/'))
  return `${dir}/${sessionId}/subagents/agent-${agentId}.jsonl`
}

export function readTranscriptUsage(target: UsageTarget): { records: UsageRecord[], title?: string | null } {
  const hostPath = target.transcriptPath
    ?? (target.agentId ? subagentTranscriptPath(target.sessionTranscriptPath, target.sessionId, target.agentId) : target.sessionTranscriptPath)
  const local = toLocalPath(hostPath)
  if (!local || !existsSync(local)) return { records: [] }
  const db = useDb()
  const row = db.prepare('SELECT offset FROM transcript_offsets WHERE path = ?').get(local) as { offset: number } | undefined
  let offset = row?.offset ?? 0
  const size = statSync(local).size
  if (size < offset) offset = 0 // file was rewritten
  if (size === offset) return { records: [] }
  const len = Math.min(size - offset, MAX_READ)
  const buf = Buffer.alloc(len)
  const fd = openSync(local, 'r')
  try {
    readSync(fd, buf, 0, len, offset)
  } finally {
    closeSync(fd)
  }
  const text = buf.toString('utf8')
  const lastNl = text.lastIndexOf('\n')
  if (lastNl < 0) return { records: [] }
  const consumed = Buffer.byteLength(text.slice(0, lastNl + 1), 'utf8')
  db.prepare('INSERT INTO transcript_offsets (path, offset, read_at) VALUES (?, ?, ?) ON CONFLICT(path) DO UPDATE SET offset = excluded.offset, read_at = excluded.read_at')
    .run(local, offset + consumed, Date.now())

  const out: UsageRecord[] = []
  let title: string | null = null
  let customTitle: string | null = null
  for (const line of text.slice(0, lastNl).split('\n')) {
    const isTitle = line.includes('"ai-title"') || line.includes('"custom-title"')
    if (!isTitle && !line.includes('"usage"')) continue
    let obj: any
    try {
      obj = JSON.parse(line)
    } catch {
      continue
    }
    // Claude Code's own short session title (the one /resume lists); the newest wins.
    if (obj?.type === 'ai-title' && typeof obj.aiTitle === 'string' && obj.aiTitle.trim()) {
      title = obj.aiTitle.trim()
      continue
    }
    // A title the user chose with /rename.
    if (obj?.type === 'custom-title' && typeof obj.customTitle === 'string' && obj.customTitle.trim()) {
      customTitle = obj.customTitle.trim()
      continue
    }
    const msg = obj?.message
    if (obj?.type !== 'assistant' || !msg?.usage || !msg.id) continue
    if (msg.model === '<synthetic>') continue
    const u = msg.usage
    out.push({
      messageId: String(msg.id),
      agentId: target.agentId ?? (obj.isSidechain && obj.agentId ? String(obj.agentId) : null),
      ts: obj.timestamp ? Date.parse(obj.timestamp) || Date.now() : Date.now(),
      model: msg.model ?? null,
      effort: typeof obj.effort === 'string' ? obj.effort : null,
      input: Number(u.input_tokens ?? 0),
      output: Number(u.output_tokens ?? 0),
      cacheRead: Number(u.cache_read_input_tokens ?? 0),
      cacheWrite: Number(u.cache_creation_input_tokens ?? 0),
      cacheWrite1h: Number(u.cache_creation?.ephemeral_1h_input_tokens ?? 0)
    })
  }
  return { records: out, title, customTitle }
}

// Per transcript: how far it was read for skills, and what was found (lists only grow within a session).
const skillCache = new Map<string, { offset: number, skills: Map<string, string> }>()

/** Skills the session can use. Claude Code writes them as `{"type":"attachment","attachment":{"type":"skill_listing",
 *  names, content: "- name: description\n…", isInitial}}`: the first lists all, later ones add. Read on demand
 *  (the "/" picker), from where the last read stopped. */
export function readTranscriptSkills(transcriptPath: string | null): { name: string, description: string }[] {
  const local = toLocalPath(transcriptPath)
  if (!local || !existsSync(local)) return []
  const size = statSync(local).size
  let c = skillCache.get(local) ?? { offset: 0, skills: new Map<string, string>() }
  if (size < c.offset) c = { offset: 0, skills: new Map() }
  if (size > c.offset) {
    const buf = Buffer.alloc(size - c.offset)
    const fd = openSync(local, 'r')
    try {
      readSync(fd, buf, 0, buf.length, c.offset)
    } finally {
      closeSync(fd)
    }
    const text = buf.toString('utf8')
    const lastNl = text.lastIndexOf('\n')
    for (const line of text.slice(0, lastNl).split('\n')) {
      if (!line.includes('"skill_listing"')) continue
      try {
        const a = JSON.parse(line)?.attachment
        if (a?.type !== 'skill_listing' || !Array.isArray(a.names)) continue
        if (a.isInitial) c.skills.clear()
        const lines = String(a.content ?? '').split('\n')
        for (const n of a.names as string[]) {
          const l = lines.find(x => x.startsWith(`- ${n}:`))
          c.skills.set(n, l ? l.slice(n.length + 3).trim() : '')
        }
      } catch {}
    }
    c.offset += Buffer.byteLength(text.slice(0, lastNl + 1), 'utf8')
    skillCache.set(local, c)
  }
  return [...c.skills].map(([name, description]) => ({ name, description })).sort((a, b) => a.name.localeCompare(b.name))
}
