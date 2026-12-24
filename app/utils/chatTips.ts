/** The small tips above the message box, like the ones Claude Code shows in the terminal. `command` works in a New Chat as
 *  typed there; without one it is a tip about the dashboard. Short: the line is cut, not wrapped. */
export interface ChatTip { command?: string, text: string }

export const CHAT_TIPS: ChatTip[] = [
  { command: '/btw', text: 'asks something on the side, Claude keeps working' },
  { command: '/remote-control', text: 'continues this chat on your phone' },
  { command: '/compact', text: 'sums up a long chat to make room' },
  { command: '/context', text: 'shows what fills the context window' },
  { command: '/usage', text: 'shows what counts toward your plan limits' },
  { command: '/resume', text: 'opens an earlier chat of this folder' },
  { command: '/rename', text: 'gives this chat a name you will find again' },
  { command: '/clear', text: 'starts fresh in the same folder' },
  { command: '/recap', text: 'says in one line where this chat stands' },
  { command: '/goal', text: 'keeps Claude working until a condition is met' },
  { command: '/loop', text: 'repeats a task, for example /loop 5m check the build' },
  { command: '/mcp', text: 'switches MCP servers on and off' },
  { command: '/init', text: 'writes a CLAUDE.md about this project' },
  { command: '/code-review', text: 'looks for bugs in your changes' },
  { command: '/security-review', text: 'checks your changes for security problems' },
  { command: '/simplify', text: 'tidies the code you just changed' },
  { command: '/skill-doctor', text: 'finds skills that cost context and are never used' },
  { command: '/insights', text: 'reports how you use Claude Code' },
  { command: '/doctor', text: 'checks your Claude Code setup' },
  { text: 'Type / anywhere in a message to use a skill' },
  { text: 'Paste or drop a picture to show it to Claude' }
]

/** Which tip to show now: a new one every 40 s, in an order of its own per chat, all of them before one comes again. */
export function tipAt(list: ChatTip[], seed: string, now: number): ChatTip | null {
  if (!list.length) return null
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const order = list.map((t, i) => ({ t, k: Math.imul(h ^ (i + 1) * 0x9E3779B1, 0x85EBCA6B) >>> 0 })).sort((a, b) => a.k - b.k)
  return order[Math.floor(now / 40_000) % order.length]!.t
}
