// Polled by a waiting Stop hook: has a reply been typed in the dashboard?
import type { Attachment } from '#shared/types'

export default defineEventHandler((event) => {
  requireHookToken(event)
  const q = getQuery(event)
  const sid = String(q.sid ?? '')
  const rid = String(q.rid ?? '')
  const s = useDb().prepare('SELECT runtime, transcript_path, reply_waiter, reply_until, reply_text, reply_files FROM sessions WHERE id = ?').get(sid) as Record<string, any> | undefined
  // Replaced by a newer waiter, a new prompt, the session ended, or the wait is over.
  if (!s || s.reply_waiter !== rid || !(s.reply_until > Date.now())) return { state: 'gone' }
  if (!s.reply_text) return { state: 'pending' }
  const text = String(s.reply_text)
  const files: Attachment[] = s.reply_files ? JSON.parse(s.reply_files) : []
  // The conversation keeps what was typed ("/caveman lite"); Claude gets it worded as a request to run the skill.
  deliverReply(sid, text, files)
  let out = withSkills(text, s.runtime, s.transcript_path)
  // Claude Code does not expand @file in a hook message: it gets the paths and opens them with its Read tool.
  if (files.length) out += `\n\nFiles attached from Crewdeck (open them with the Read tool):\n${files.map(f => `- ${replyHostPath(f.ref)}`).join('\n')}`
  return { state: 'reply', text: out }
})
