// The language files against the texts in the code (app/utils/i18n.ts).
//   node scripts/i18n.mjs          what is wrong: exit 1 for a mistake; texts without a translation are only counted
//   node scripts/i18n.mjs --write  adds missing texts to every file (empty: they show in English) and takes unused ones out
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SERVER_TEXTS } from '../shared/serverTexts.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const STRING = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"`
const CALL = new RegExp(String.raw`(?<![\w.$])(tr|trn)\(\s*`, 'g')
const plain = s => (s[0] === "'" ? s.slice(1, -1).replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c)) : JSON.parse(s))

// Refusals that only a wrong call gets, never a click in the page.
const NOT_SHOWN = /^(Bad (file path|or missing|task id)|Choose files,|Colour must|Expected an|Give a |No (content|path given)|Not a (URL|commit hash)|Only (Crewdeck’s launcher|http and|on localhost)|Pick a |The path must|Up to 120|answers must|message is a|op must|target must|text is a)/

export function textsIn(source) {
  const texts = []; const bad = []
  for (const m of source.matchAll(CALL)) {
    let rest = source.slice(m.index + m[0].length)
    const line = source.slice(0, m.index).split('\n').length
    if (m[1] === 'trn') { // the number first: up to the comma outside brackets
      let depth = 0; let i = 0
      for (; i < rest.length && !(rest[i] === ',' && !depth); i++) depth += '([{'.includes(rest[i]) ? 1 : ')]}'.includes(rest[i]) ? -1 : 0
      rest = rest.slice(i + 1)
    }
    const found = new RegExp(m[1] === 'tr' ? String.raw`^(${STRING})\s*[,)]` : String.raw`^\s*(${STRING})\s*,\s*(${STRING})\s*[,)]`).exec(rest)
    if (found) texts.push(...found.slice(1).map(plain)); else bad.push(`${line}: ${rest.slice(0, 50).split('\n')[0]}`)
  }
  return { texts, bad }
}
export const marks = s => [...s.matchAll(/\{\w+\}/g)].map(m => m[0]).sort().join()

function run() {
  const problems = []; const used = new Set()
  const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(dir, e.name)) : /\.(vue|ts)$/.test(e.name) ? [join(dir, e.name)] : []))
  for (const f of walk(join(root, 'app'))) {
    if (f.endsWith('i18n.ts')) continue
    const { texts, bad } = textsIn(readFileSync(f, 'utf8'))
    texts.forEach(t => used.add(t)); bad.forEach(b => problems.push(`${relative(root, f)}:${b}  ← tr() needs a written-out text`))
  }
  SERVER_TEXTS.forEach(t => used.add(t))
  for (const f of walk(join(root, 'server'))) {
    for (const m of readFileSync(f, 'utf8').matchAll(new RegExp(String.raw`statusMessage:\s*(?:[\w.?!]+ (?:\?\?|\|\|) )?(${STRING})`, 'g'))) {
      const t = plain(m[1])
      if (!SERVER_TEXTS.includes(t) && !NOT_SHOWN.test(t)) problems.push(`${relative(root, f)}: "${t}" is not in shared/serverTexts.ts`)
    }
  }
  const dir = join(root, 'app/locales'); const missing = {}
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json'))) {
    let words = JSON.parse(readFileSync(join(dir, f), 'utf8'))
    if (process.argv.includes('--write')) {
      words = Object.fromEntries([...used].sort((a, b) => a.localeCompare(b, 'en')).map(t => [t, words[t] ?? '']))
      writeFileSync(join(dir, f), JSON.stringify(words, null, 2) + '\n')
    }
    for (const [en, there] of Object.entries(words)) {
      if (!used.has(en)) problems.push(`${f}: "${en}" is not in the code (node scripts/i18n.mjs --write takes it out)`)
      else if (typeof there !== 'string') problems.push(`${f}: "${en}" must be a text`)
      else if (there && marks(there) !== marks(en)) problems.push(`${f}: "${en}" and its translation must have the same {…}: "${there}"`)
    }
    missing[f] = [...used].filter(t => !words[t]).length
  }
  problems.forEach(p => console.log(p))
  console.log(`i18n: ${problems.length ? `${problems.length} mistakes` : 'ok'} (${used.size} texts; not translated: ${Object.entries(missing).map(([f, n]) => `${f} ${n}`).join(', ')})`)
  process.exit(problems.length ? 1 : 0)
}
if (process.argv[1] === fileURLToPath(import.meta.url)) run()
