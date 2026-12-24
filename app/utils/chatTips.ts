import { tr } from './i18n.ts'

/** The small tips above the message box, like the ones Claude Code shows in the terminal. `command` works in a New Chat as
 *  typed there; without one it is a tip about the dashboard. Short: the line is cut, not wrapped. */
export interface ChatTip { command?: string, text: string }

export const CHAT_TIPS: ChatTip[] = [
  { command: '/btw', get text() { return tr('asks something on the side, Claude keeps working') } },
  { command: '/remote-control', get text() { return tr('continues this chat on your phone') } },
  { command: '/compact', get text() { return tr('sums up a long chat to make room') } },
  { command: '/context', get text() { return tr('shows what fills the context window') } },
  { command: '/usage', get text() { return tr('shows what counts toward your plan limits') } },
  { command: '/resume', get text() { return tr('opens an earlier chat of this folder') } },
  { command: '/rename', get text() { return tr('gives this chat a name you will find again') } },
  { command: '/clear', get text() { return tr('starts fresh in the same folder') } },
  { command: '/recap', get text() { return tr('says in one line where this chat stands') } },
  { command: '/goal', get text() { return tr('keeps Claude working until a condition is met') } },
  { command: '/loop', get text() { return tr('repeats a task, for example /loop 5m check the build') } },
  { command: '/mcp', get text() { return tr('switches MCP servers on and off') } },
  { command: '/init', get text() { return tr('writes a CLAUDE.md about this project') } },
  { command: '/code-review', get text() { return tr('looks for bugs in your changes') } },
  { command: '/security-review', get text() { return tr('checks your changes for security problems') } },
  { command: '/simplify', get text() { return tr('tidies the code you just changed') } },
  { command: '/skill-doctor', get text() { return tr('finds skills that cost context and are never used') } },
  { command: '/insights', get text() { return tr('reports how you use Claude Code') } },
  { command: '/doctor', get text() { return tr('checks your Claude Code setup') } },
  { get text() { return tr('Type / anywhere in a message to use a skill') } },
  { get text() { return tr('Paste or drop a picture to show it to Claude') } }
]

/** Which tip to show now: a new one every 40 s, in an order of its own per chat, all of them before one comes again. */
export function tipAt(list: ChatTip[], seed: string, now: number): ChatTip | null {
  if (!list.length) return null
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const order = list.map((t, i) => ({ t, k: Math.imul(h ^ (i + 1) * 0x9E3779B1, 0x85EBCA6B) >>> 0 })).sort((a, b) => a.k - b.k)
  return order[Math.floor(now / 40_000) % order.length]!.t
}
