import { shallowRef } from 'vue'

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]!)

const OTHER_NAMES: Record<string, string> = { jsonc: 'json', jsonl: 'json', ndjson: 'json', py: 'python', ps1: 'powershell', pwsh: 'powershell', shell: 'bash', console: 'bash', docker: 'dockerfile', patch: 'diff', kt: 'kotlin', rs: 'rust', golang: 'go' }
const NONE = new Set(['', 'text', 'txt', 'plain', 'plaintext', 'code', 'output', 'log', 'mermaid'])
const LONGEST = 60_000

/** Per language: how to colour it, or null when there is no such language. Filled when a block first asks for it. */
const painters = shallowRef<Record<string, ((text: string) => string) | null>>({})
const asked = new Set<string>()

async function load(name: string) {
  let paint: ((text: string) => string) | null = null
  try {
    // The code panel's languages; each is fetched from Crewdeck itself, only when needed.
    const [{ LanguageDescription }, { languages }, { highlightCode, classHighlighter }] = await Promise.all([import('@codemirror/language'), import('@codemirror/language-data'), import('@lezer/highlight')])
    const found = LanguageDescription.matchLanguageName(languages, name, false) ?? LanguageDescription.matchFilename(languages, `x.${name}`) ?? LanguageDescription.matchFilename(languages, name)
    const parser = found && (await found.load()).language.parser
    if (parser) {
      paint = (text) => {
        let html = ''
        highlightCode(text, parser.parse(text), classHighlighter, (part, classes) => { html += classes ? `<span class="${classes}">${escapeHtml(part)}</span>` : escapeHtml(part) }, () => { html += '\n' })
        return html
      }
    }
  } catch { /* stays plain */ }
  painters.value = { ...painters.value, [name]: paint }
}

/** Code as safe HTML with colours (`.tok-…` in main.css). Plain until its language is loaded; inside a computed it then draws again. */
export function codeHtml(text: string, language: string): string {
  const lower = language.toLowerCase()
  const name = OTHER_NAMES[lower] ?? lower
  if (NONE.has(name) || text.length > LONGEST) return escapeHtml(text)
  const paint = painters.value[name]
  if (paint === undefined && !asked.has(name)) { asked.add(name); load(name) }
  try { return paint ? paint(text) : escapeHtml(text) } catch { return escapeHtml(text) }
}
