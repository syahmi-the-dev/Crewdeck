// Search in files (Ctrl+Shift+F in the code panel): `q` under `root`, as text or a regular expression (`regex=1`), with
// `case=1` and `word=1`. In a git repository `git grep` (Perl-style regex like JavaScript's; ignored files left out); elsewhere each file under 1 MB is read
// (binary ones skipped). Up to 2000 hits → `{ files: [{ path, hits: [{ line, col, text }] }], total, truncated }`.
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gitGrep, type SearchHit, type SearchOpts } from '../../utils/git'

const MAX = 2000

export default defineEventHandler(async (event) => {
  requireDashboardRead(event)
  const q = getQuery(event)
  const root = codePath(q.root)
  const query = String(q.q ?? '')
  if (!query.trim()) return { files: [], total: 0, truncated: false }
  if (query.length > 500) throw createError({ statusCode: 400, statusMessage: 'Search text too long' })
  try { if (!statSync(root).isDirectory()) throw new Error('') } catch { throw createError({ statusCode: 404, statusMessage: 'Folder not found' }) }
  const o: SearchOpts = { regex: q.regex === '1', caseSensitive: q.case === '1', word: q.word === '1' }

  let r = await gitGrep(root, query, o, MAX)
  if (!r) {
    let re: RegExp
    try {
      const src = o.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      re = new RegExp(o.word ? `\\b(?:${src})\\b` : src, o.caseSensitive ? 'g' : 'gi')
    } catch (e: any) {
      throw createError({ statusCode: 400, statusMessage: `Not a valid regular expression: ${e.message}` })
    }
    const hits: SearchHit[] = []
    let truncated = false
    outer: for (const rel of walkFiles(root).files) {
      let buf: Buffer
      try {
        if (statSync(join(root, rel)).size > 1024 * 1024) continue
        buf = readFileSync(join(root, rel))
      } catch { continue }
      if (buf.subarray(0, 8000).includes(0)) continue
      const lines = buf.toString('utf8').split(/\r?\n/)
      let perFile = 0
      for (let i = 0; i < lines.length; i++) {
        re.lastIndex = 0
        const m = re.exec(lines[i]!)
        if (!m) continue
        hits.push({ path: rel, line: i + 1, col: m.index + 1, text: lines[i]!.slice(0, 400) })
        if (hits.length >= MAX) { truncated = true; break outer }
        if (++perFile >= 50) break
      }
    }
    r = { hits, truncated }
  }
  const files: { path: string, hits: Omit<SearchHit, 'path'>[] }[] = []
  for (const h of r.hits) {
    const last = files.at(-1)
    const hit = { line: h.line, col: h.col, text: h.text }
    if (last?.path === h.path) last.hits.push(hit)
    else files.push({ path: h.path, hits: [hit] })
  }
  return { files, total: r.hits.length, truncated: r.truncated }
})
