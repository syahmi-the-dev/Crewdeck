// Reads Claude's side of the conversation from a Claude Code transcript for the session panel: thinking, text,
// tool calls with their results, and built-in command output, like Claude Code shows them. Read on demand from where
// the last read stopped (cached per file), masked, and never written to the database. Write/Edit inputs become sizes
// (maskDeep) and Read results send only their line count; what an edit changed comes as a separate masked diff, which
// the API drops when Settings → Show code changes is off.
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs'
import type { ChatAnswer, ChatDiff, ChatEntry, ChatToolResult } from '#shared/types'
import { maskDeep, maskString, maskTrim } from '../../utils/mask'
import { toLocalPath } from './transcript'
import { PLAN_TOOL, summariseToolInput } from './index'

type Item = ChatEntry
type ToolItem = Extract<ChatEntry, { kind: 'tool' }>
interface Todo { content: string | null, status: string }
/** `images`: where the transcript line holding a tool result's pictures starts, and its length. `plan`: Claude Desktop's checklist now. */
interface Cache { offset: number, items: Item[], tools: Map<string, ToolItem>, images: Map<string, { at: number, len: number }>, plan: Todo[] | null }

const MAX_ITEMS = 600
const FIRST_READ = 16 * 1024 * 1024 // a long transcript: only its last 16 MB on the first read
const cache = new Map<string, Cache>()

const ANSI = /\x1B\[[0-9;]*[A-Za-z]/g

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((b: any) => (b?.type === 'text' ? b.text : b?.type === 'image' ? '[image]' : '')).filter(Boolean).join('\n')
}

const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit'])
const DIFF_LINES = 300

// Claude Code's patch for an edit (`toolUseResult.structuredPatch`: hunks of " ", "-", "+" lines); a new file is all "+".
function diffOf(r: any): ChatDiff | null {
  const hunks: { oldStart: number, newStart: number, lines: string[] }[] = Array.isArray(r?.structuredPatch) && r.structuredPatch.length
    ? r.structuredPatch.map((h: any) => ({ oldStart: Number(h?.oldStart) || 0, newStart: Number(h?.newStart) || 0, lines: Array.isArray(h?.lines) ? h.lines.map(String) : [] }))
    : r?.type === 'create' && typeof r.content === 'string' ? [{ oldStart: 0, newStart: 1, lines: r.content.split('\n').map((l: string) => `+${l}`) }] : []
  if (!hunks.length) return null
  let added = 0, removed = 0, kept = 0, truncated = false
  for (const h of hunks) {
    for (const l of h.lines) l[0] === '+' ? added++ : l[0] === '-' ? removed++ : 0
    const room = Math.max(0, DIFF_LINES - kept)
    if (h.lines.length > room) { h.lines = h.lines.slice(0, room); truncated = true }
    kept += h.lines.length
    h.lines = h.lines.map(l => maskString(l.length > 400 ? `${l.slice(0, 400)}…` : l))
  }
  return { hunks: hunks.filter(h => h.lines.length), added, removed, truncated }
}

/** Your answers to AskUserQuestion (`toolUseResult`: its questions and `answers` by question text); none when declined. */
function answersOf(r: any): ChatAnswer[] {
  if (!Array.isArray(r?.questions) || !r.answers || typeof r.answers !== 'object') return []
  return r.questions.slice(0, 10).filter((q: any) => typeof r.answers[q?.question] === 'string').map((q: any) => ({
    header: maskTrim(q.header, 60), question: maskTrim(q.question, 1000)!, answer: maskTrim(r.answers[q.question], 4000)!,
    options: (Array.isArray(q.options) ? q.options : []).slice(0, 10).map((o: any) => ({ label: maskTrim(o?.label, 300) ?? '', description: maskTrim(o?.description, 600) }))
  }))
}

/** Claude Desktop's plan after this call, in TodoWrite's shape (PLAN_TOOL in index.ts says how it moves on). */
function planAfter(plan: Todo[] | null, input: any): Todo[] | null {
  if (Array.isArray(input?.items)) return input.items.slice(0, 50).map((t: any) => ({ content: maskTrim(t?.content, 300), status: String(t?.status ?? 'pending') }))
  if (!plan) return plan
  if (Array.isArray(input?.done) || input?.start != null) {
    const done = (input.done ?? []).map(Number)
    return plan.map((t, i) => done.includes(i + 1) ? { ...t, status: 'completed' } : i + 1 === Number(input.start) ? { ...t, status: 'in_progress' } : t)
  }
  if (input?.advance !== true) return plan
  const next = plan.findIndex(t => t.status === 'pending')
  return plan.map((t, i) => t.status === 'in_progress' ? { ...t, status: 'completed' } : i === next ? { ...t, status: 'in_progress' } : t)
}

const PICTURES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const pictures = (content: unknown): any[] => Array.isArray(content) ? content.filter((b: any) => b?.type === 'image' && b.source?.type === 'base64' && PICTURES.has(b.source.media_type)) : []

function toolInput(name: string, input: unknown): Record<string, any> | null {
  if (!input || typeof input !== 'object') return null
  // A todo's text is in `content`, which maskDeep treats as file contents.
  if (name === 'TodoWrite' && Array.isArray((input as any).todos)) {
    return { todos: (input as any).todos.slice(0, 50).map((t: any) => ({ content: maskTrim(t?.content, 300), status: t?.status })) }
  }
  return maskDeep(input, 600) as Record<string, any>
}

function onLine(c: Cache, o: any, at: number, len: number) {
  if (o?.isSidechain) return
  const ts = Date.parse(o?.timestamp) || Date.now()
  const content = o?.message?.content
  // Claude Code compacted the conversation (auto at its threshold, or /compact).
  if (o?.type === 'system' && o.subtype === 'compact_boundary') {
    const m = o.compactMetadata ?? {}
    const k = (n: unknown) => typeof n === 'number' ? `${Math.round(n / 1000)}k` : '?'
    c.items.push({ kind: 'output', key: o.uuid ?? `compact:${ts}`, ts, text: `✻ Conversation compacted${m.trigger === 'auto' ? ' automatically' : ''} (${k(m.preTokens)} → ${k(m.postTokens)} tokens)` })
    return
  }
  if (o?.type === 'assistant' && Array.isArray(content)) {
    if (o.message.model === '<synthetic>') return
    content.forEach((b: any, i: number) => {
      const key = `${o.uuid ?? ts}:${i}`
      if (b?.type === 'thinking') c.items.push({ kind: 'thinking', key, ts, text: maskTrim(b.thinking, 8000) ?? '' })
      else if (b?.type === 'redacted_thinking') c.items.push({ kind: 'thinking', key, ts, text: '' })
      else if (b?.type === 'text' && b.text?.trim()) c.items.push({ kind: 'assistant', key, ts, text: maskTrim(b.text, 40000)! })
      else if (b?.type === 'tool_use' && b.id) {
        if (b.name === PLAN_TOOL) c.plan = planAfter(c.plan, b.input)
        const item: ToolItem = { kind: 'tool', key: b.id, ts, name: String(b.name ?? 'Tool'), summary: maskTrim(summariseToolInput(b.name, b.input), 300), input: b.name === PLAN_TOOL && c.plan ? { todos: c.plan } : toolInput(b.name, b.input), result: null }
        c.items.push(item)
        c.tools.set(b.id, item)
      }
    })
  } else if ((o?.type === 'system' && o.subtype === 'local_command') || (o?.type === 'user' && typeof content === 'string')) {
    const raw = typeof content === 'string' ? content : String(o.content ?? '')
    // A built-in command typed by the user (/context, /usage, …): no prompt hook stores it, so it comes from here.
    const cmd = /<command-name>([^<]*)<\/command-name>[\s\S]*?<command-args>([^<]*)<\/command-args>/.exec(raw)
    if (cmd) c.items.push({ kind: 'user', key: o.uuid ?? `cmd:${ts}`, ts, text: maskTrim(`${cmd[1]} ${cmd[2]}`.trim(), 2000)!, via: null, attachments: [] })
    // … and its output.
    const out = /<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/.exec(raw)
    if (out?.[1]?.trim()) c.items.push({ kind: 'output', key: o.uuid ?? `out:${ts}`, ts, text: maskTrim(out[1].replace(ANSI, '').trim(), 8000)! })
  } else if (o?.type === 'user') {
    if (!Array.isArray(content)) return
    for (const b of content) {
      if (b?.type !== 'tool_result') continue
      const item = c.tools.get(b.tool_use_id)
      if (!item) continue
      const text = resultText(b.content).replace(ANSI, '')
      const result: ChatToolResult = { text: item.name === 'Read' ? '' : maskTrim(text, 3000) ?? '', lines: text ? text.split('\n').length : 0, error: !!b.is_error }
      const images = pictures(b.content).length
      if (images) { result.images = images; c.images.set(b.tool_use_id, { at, len }) }
      item.result = result
      if (FILE_TOOLS.has(item.name) && !b.is_error) item.diff = diffOf(o.toolUseResult)
      if (item.name === 'AskUserQuestion' && !b.is_error) {
        const answers = answersOf(o.toolUseResult)
        if (answers.length) item.answers = answers
      }
      c.tools.delete(b.tool_use_id)
    }
  }
}

/** Claude's side of the main conversation (not subagents'), plus built-in commands typed, oldest first (last 600). */
export function readTranscriptChat(transcriptPath: string | null): Item[] {
  const local = toLocalPath(transcriptPath)
  if (!local || !existsSync(local)) return []
  const size = statSync(local).size
  const old = cache.get(local)
  const fresh = !old || size < old.offset
  const c: Cache = fresh ? { offset: Math.max(0, size - FIRST_READ), items: [], tools: new Map(), images: new Map(), plan: null } : old
  if (size > c.offset) {
    const start = c.offset
    const buf = Buffer.alloc(size - start)
    const fd = openSync(local, 'r')
    try {
      readSync(fd, buf, 0, buf.length, start)
    } finally {
      closeSync(fd)
    }
    const text = buf.toString('utf8')
    const lastNl = text.lastIndexOf('\n')
    if (lastNl >= 0) {
      const lines = text.slice(0, lastNl).split('\n')
      let next = start
      // Started mid-file: the first line is a fragment (perhaps cut inside a character: measured in the bytes).
      if (fresh && start > 0) { lines.shift(); next += buf.indexOf(10) + 1 }
      for (const line of lines) {
        const at = next
        const len = Buffer.byteLength(line)
        next += len + 1
        if (!line.includes('"assistant"') && !line.includes('"user"') && !line.includes('"local_command"') && !line.includes('"compact_boundary"')) continue
        try { onLine(c, JSON.parse(line), at, len) } catch {}
      }
      c.offset = start + Buffer.byteLength(text.slice(0, lastNl + 1), 'utf8')
      if (c.items.length > MAX_ITEMS) c.items.splice(0, c.items.length - MAX_ITEMS)
    }
  }
  // Keep the cache small: the panels open in this server's life, the newest last.
  cache.delete(local)
  cache.set(local, c)
  if (cache.size > 30) cache.delete(cache.keys().next().value!)
  return c.items
}

/** The `n`th picture in a tool result, read again from its transcript line (never kept). */
export function readTranscriptImage(transcriptPath: string | null, toolId: string, n: number): { type: string, data: Buffer } | null {
  readTranscriptChat(transcriptPath) // fills the cache when the server restarted or the panel is long closed
  const local = toLocalPath(transcriptPath)
  const where = local ? cache.get(local)?.images.get(toolId) : null
  if (!local || !where) return null
  const buf = Buffer.alloc(where.len)
  const fd = openSync(local, 'r')
  try { readSync(fd, buf, 0, where.len, where.at) } finally { closeSync(fd) }
  let line: any
  try { line = JSON.parse(buf.toString('utf8')) } catch { return null }
  const result = line?.message?.content?.find?.((b: any) => b?.type === 'tool_result' && b.tool_use_id === toolId)
  const picture = pictures(result?.content)[n]
  return picture ? { type: picture.source.media_type, data: Buffer.from(String(picture.source.data), 'base64') } : null
}
