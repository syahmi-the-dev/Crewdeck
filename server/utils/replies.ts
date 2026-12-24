import { adapterFor } from '../adapters'

/** Known skills named after a space somewhere other than the very start ("fix it, then /review"): a runtime runs a
 *  slash command only when the message starts with it, so the agent gets a note to use them. */
export function withSkillMentions(text: string, runtime: string, names: Set<string>): string {
  const adapter = adapterFor(runtime)
  if (!adapter.skillMentions || !text.includes('/')) return text
  const found = new Set<string>()
  for (const m of text.matchAll(/(^|\s)\/([\w:.-]+)/g)) {
    if (m.index! + m[1]!.length > 0 && names.has(m[2]!)) found.add(m[2]!)
  }
  return found.size ? `${text}\n\n${adapter.skillMentions([...found])}` : text
}

/** Each queued reply (they are joined by a blank line) that is "/<skill> args", for a skill the session has; skills
 *  named elsewhere in the text get a note. */
export function withSkills(text: string, runtime: string, transcriptPath: string | null): string {
  if (!text.includes('/')) return text
  const adapter = adapterFor(runtime)
  if (!adapter.skillPrompt || !adapter.readSkills) return text
  const names = new Set(adapter.readSkills(transcriptPath).map(x => x.name))
  return text.split('\n\n').map((part) => {
    const m = /^\/([\w:./-]+)(?:\s+([\s\S]*))?$/.exec(part.trim())
    if (m && names.has(m[1]!)) {
      const args = (m[2] ?? '').trim()
      return adapter.skillPrompt!(m[1]!, args) + withSkillMentions(` ${args}`, runtime, names).slice(args.length + 1)
    }
    return withSkillMentions(part, runtime, names)
  }).join('\n\n')
}
