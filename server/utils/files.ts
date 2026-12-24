// Attachments: files attached in Claude Code (its uploads folder, mounted read-only) and files sent with a
// dashboard reply (written under the hook folder, which Claude Code on the host can read).
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import type { Attachment } from '#shared/types'
import { attachmentKind } from '#shared/types'
import { join } from 'node:path'

const ROOTS: Record<string, () => string> = {
  uploads: () => process.env.OBSERVER_UPLOADS_DIR || join(process.env.HOST_CLAUDE_DIR || join(homedir(), '.claude'), 'uploads'),
  replies: () => join(process.env.OBSERVER_SPOOL_DIR || join(homedir(), '.the-observer'), 'replies')
}

export const repliesDir = () => ROOTS.replies!()

/** A New Chat message with files (refs from POST /api/attachments): the text plus the host paths Claude opens with Read.
 *  '' when there is neither text nor a file. */
export function withAttachedFiles(textIn: unknown, attachments: unknown): string {
  const text = typeof textIn === 'string' ? textIn.trim() : ''
  const refs = Array.isArray(attachments) ? attachments.filter((r): r is string => typeof r === 'string') : []
  if (refs.length > 10) throw createError({ statusCode: 400, statusMessage: 'Up to 10 files per message' })
  for (const ref of refs) {
    const path = ref.startsWith('replies/') ? attachmentPath(ref) : null
    if (!path || !existsSync(path)) throw createError({ statusCode: 400, statusMessage: 'An attached file was not found; attach it again' })
  }
  if (!refs.length) return text
  const list = refs.map(r => `- ${replyHostPath(r)}`).join('\n')
  return `${text || (refs.length === 1 ? 'See the attached file.' : 'See the attached files.')}\n\nAttached files (open them with the Read tool):\n${list}`
}

/** A message sent with files from the dashboard carries "Attached files (open them with the Read tool):" and one host
 *  path per line (desk send, reply delivery). For the conversation: the text without that list, the files as attachments. */
export function splitSentFiles(text: string): { text: string, attachments: Attachment[] } {
  const m = /\n*Attached files \(open them with the Read tool\):\n((?:- .*(?:\n|$))+)/.exec(text)
  if (!m) return { text, attachments: [] }
  const attachments: Attachment[] = []
  for (const line of m[1]!.split('\n')) {
    const p = /[\\/]replies[\\/]([\w-]+)[\\/]([^\\/]+?)\s*$/.exec(line)
    if (p) attachments.push({ ref: `replies/${p[1]}/${p[2]}`, name: p[2]!, kind: attachmentKind(p[2]!) })
  }
  return { text: (text.slice(0, m.index) + text.slice(m.index + m[0].length)).trim(), attachments }
}

/** "<root>/<folder>/<name>" → the file's path inside that root; null for anything else (no `..`, no extra levels). */
export function attachmentPath(ref: string): string | null {
  const parts = ref.split('/')
  if (parts.length !== 3) return null
  const [root, folder, name] = parts as [string, string, string]
  if (!ROOTS[root] || !/^[\w-]+$/.test(folder) || !name || name === '.' || name === '..' || /[\\\0]/.test(name)) return null
  return join(ROOTS[root]!(), folder, name)
}

/** Where Claude Code, on the host, finds a file sent from the dashboard. */
export function replyHostPath(ref: string): string {
  const [, folder, name] = ref.split('/')
  const base = process.env.OBSERVER_HOOK_DIR || process.env.OBSERVER_SPOOL_DIR || join(homedir(), '.the-observer')
  return `${base.replace(/\\/g, '/')}/replies/${folder}/${name}`
}
