import { dateLocale, tr } from './i18n.ts'

export function formatTokens(n: number | null | undefined): string {
  const v = Number(n) || 0
  if (v < 1000) return String(v)
  if (v < 10_000) return `${(v / 1000).toFixed(1)}K`
  if (v < 1_000_000) return `${Math.round(v / 1000)}K`
  if (v < 10_000_000) return `${(v / 1_000_000).toFixed(2)}M`
  if (v < 1_000_000_000) return `${(v / 1_000_000).toFixed(1)}M`
  return `${(v / 1_000_000_000).toFixed(2)}B`
}

export function formatNumber(n: number | null | undefined): string {
  return (Number(n) || 0).toLocaleString(dateLocale())
}

export function formatDuration(ms: number | null | undefined): string {
  const v = Math.max(0, Number(ms) || 0)
  const s = Math.floor(v / 1000)
  if (s < 60) return tr('{s}s', { s })
  const m = Math.floor(s / 60)
  if (m < 60) return tr('{m}m {s}s', { m, s: String(s % 60).padStart(2, '0') })
  const h = Math.floor(m / 60)
  if (h < 24) return tr('{h}h {m}m', { h, m: String(m % 60).padStart(2, '0') })
  const d = Math.floor(h / 24)
  return tr('{d}d {h}h', { d, h: h % 24 })
}

/** How long a session has waited for you ("12m"), for statuses in the Needs you queue; null while working or under a minute. */
export function waitingFor(s: { status: string, statusSince: number }, now = Date.now()): { text: string, long: boolean } | null {
  if (!['needs_approval', 'your_turn', 'failed', 'unresponsive'].includes(s.status)) return null
  const m = Math.floor((now - s.statusSince) / 60_000)
  if (m < 1) return null
  return { text: m < 60 ? tr('{m}m', { m }) : tr('{h}h {m}m', { h: Math.floor(m / 60), m: m % 60 }), long: m >= 10 }
}

export function formatAgo(ts: number | null | undefined, now = Date.now()): string {
  if (!ts) return '—'
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 5) return tr('just now')
  if (s < 60) return tr('{n}s ago', { n: s })
  const m = Math.floor(s / 60)
  if (m < 60) return tr('{n}m ago', { n: m })
  const h = Math.floor(m / 60)
  if (h < 24) return tr('{n}h ago', { n: h })
  return tr('{n}d ago', { n: Math.floor(h / 24) })
}

export function formatClock(ts: number | null | undefined, withSeconds = false): string {
  if (!ts) return '—'
  return new Date(ts).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit', ...(withSeconds ? { second: '2-digit' } : {}) })
}

export function formatDateTime(ts: number | null | undefined): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  return sameDay
    ? tr('Today {time}', { time: formatClock(ts) })
    : d.toLocaleString(dateLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function shortId(id: string | null | undefined): string {
  return id ? id.replace(/^agent-/, '').slice(0, 6) : ''
}

/** "general-purpose" → "General Purpose" (display only; filters and icons keep the real name). */
export function titleCase(name: string): string {
  return name.replace(/[-_]+/g, ' ').replace(/\b\p{L}/gu, ch => ch.toUpperCase())
}

/** Format leading snake_case failure codes (e.g. "rate_limit" → "Rate Limit") for display. */
export function formatFailureReason(reason: string): string {
  return trServer(reason).replace(/^[a-z0-9]+(?:_[a-z0-9]+)+(?=:|$)/, code => titleCase(code))
}

export function modelLabel(model: string | null | undefined): string | null {
  if (!model) return null
  const m = model.toLowerCase().match(/(opus|sonnet|haiku|fable|mythos)[-_ ]?(\d+)(?:[-_.](\d+))?/)
  if (!m) return model
  const name = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1)
  const ver = m[3] && m[3].length <= 2 ? `${m[2]}.${m[3]}` : m[2]
  return `${name} ${ver}`
}

/** "Sonnet 5.5 High": model and reasoning effort; either part may be missing. */
export function modelEffortLabel(model: string | null | undefined, effort: string | null | undefined): string | null {
  const e = effort ? (effort === 'xhigh' ? 'XHigh' : effort.charAt(0).toUpperCase() + effort.slice(1)) : null
  return [modelLabel(model), e].filter(Boolean).join(' ') || null
}

export function startOfToday(): number {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** A tool's name as the conversation shows it: mcp__server__tool → "server · tool". */
/** The "next step" card's tools, both `{recap, ask, actions: [{label}]}` (NextStepCard.vue): Claude Desktop's, and
 *  the one Crewdeck gives New Chats (scripts/nextStepMcp.mjs). */
export const isNextStep = (tool: string) => tool === 'mcp__ccd_turn__wrap_up' || tool === 'mcp__observer__next_step'

/** Markdown as plain words (read aloud, chapter titles): code blocks left out, link text kept. */
export function plainText(md: string): string {
  return md.replace(/```[\s\S]*?(```|$)/g, '\n').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*\|?[\s:|-]+\|\s*$/gm, '').replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '').replace(/\|/g, ' ')
    .replace(/\*\*|__|`/g, '').replace(/(^|\s)[*_](\S[^*_\n]*)[*_]/g, '$1$2').replace(/\n{2,}/g, '\n').trim()
}
/** A reply's chapter title: its first heading, else its first sentence. */
export function chapterTitle(md: string): string {
  const line = plainText(/^#{1,6}\s+.+$/m.exec(md)?.[0] ?? md).split('\n')[0]!
  const t = (/^.{12,}?[.!?:](?=\s|$)/.exec(line)?.[0] ?? line).replace(/[.:]$/, '')
  // 'Reply' stays English: the title is kept with the chapter and goes into the /btw prompt.
  return t.length > 70 ? `${t.slice(0, 69).trimEnd()}…` : t || 'Reply'
}

// Tools that do the same thing, and how a run of them reads: once, or n times.
const TOOL_WORDS: [string[], () => string, (n: number) => string][] = [
  [['Bash', 'PowerShell'], () => tr('ran a command'), n => tr('ran {n} commands', { n })],
  [['Read'], () => tr('read a file'), n => tr('read {n} files', { n })],
  [['Edit', 'Write', 'MultiEdit', 'NotebookEdit'], () => tr('edited a file'), n => tr('edited {n} files', { n })],
  [['Grep', 'Glob'], () => tr('searched the code'), n => tr('searched the code {n} times', { n })],
  [['WebSearch'], () => tr('searched the web'), n => tr('searched the web {n} times', { n })],
  [['WebFetch'], () => tr('read a web page'), n => tr('read {n} web pages', { n })],
  [['Agent', 'Task'], () => tr('started a subagent'), n => tr('started {n} subagents', { n })],
  [['Skill'], () => tr('used a skill'), n => tr('used {n} skills', { n })]
]
/** Tool calls in words, as Claude Desktop says them: "Ran 2 commands, read a file". Files count once each. */
export function toolsSummary(tools: { name: string, input?: Record<string, any> | null }[]): string {
  const seen = new Map<string, { one: string, many: (n: number) => string, of: Set<unknown> }>()
  tools.forEach((t, i) => {
    const w = TOOL_WORDS.find(([names]) => names.includes(t.name))
    const label = toolLabel(t.name).split(' · ')[0]!
    const one = w ? w[1]() : tr('used {tool}', { tool: label })
    const many = w ? w[2] : (n: number) => tr('used {tool} ×{n}', { tool: label, n })
    if (!seen.has(one)) seen.set(one, { one, many, of: new Set() })
    seen.get(one)!.of.add(t.input?.file_path ?? t.input?.notebook_path ?? i)
  })
  const text = [...seen.values()].map(s => s.of.size === 1 ? s.one : s.many(s.of.size)).join(tr(', '))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function toolLabel(name: string): string {
  if (name === 'mcp__ccd_turn__update_plan') return tr('Plan') // Claude Desktop's checklist
  if (isNextStep(name)) return tr('Next step')
  const m = /^mcp__(.+?)__(.+)$/.exec(name)
  return m ? `${m[1]!.replace(/^claude_ai_/, '')} · ${m[2]}` : name
}

/** Characters that take no space or turn the reading direction, made visible: a request to approve must read as it is. */
export const showHidden = (s: string) => s.replace(/\r(?!\n)|[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\xAD\u061C\u180E\u200B\u200E\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g,
  c => `⟨U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`)
