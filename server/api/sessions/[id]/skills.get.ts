// Commands and skills the session can use, for the "/" picker in the reply box. A running New Chat lists what its
// own Claude Code offers (built-in commands too); other sessions, the skills read from the runtime's transcript.
import type { CommandInfo } from '#shared/types'
import { adapterFor } from '../../../adapters'

const BTW: CommandInfo = { name: 'btw', description: 'Ask a quick side question without interrupting Claude (not saved in the chat)', argumentHint: '<question>', kind: 'command' }

export default defineEventHandler((event): CommandInfo[] => {
  requireDashboardRead(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const desk = deskCommands(id)
  // /btw is answered by the dashboard (Claude Code's side_question), so it is listed even where headless mode lacks it.
  if (desk?.length) return desk.some(c => c.name === 'btw') ? desk : [...desk, BTW]
  const s = useDb().prepare('SELECT runtime, transcript_path FROM sessions WHERE id = ?').get(id) as { runtime: string, transcript_path: string | null } | undefined
  if (!s) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  return (adapterFor(s.runtime).readSkills?.(s.transcript_path) ?? []).map(k => ({ ...k, kind: 'skill' as const }))
})
