// Replace in files (the code panel's Search): {root, q, regex?, case?, word?, replace, files?} → {files, replacements,
// skipped}. Matches like GET /api/code/search (line by line); `files` (relative to root) limits it to those, else every
// file with a match (git grep -l in a repository, else a walk; files over 1 MB skipped there, as the search does).
// Each file is read again and written back with its line endings and BOM; binary, non-UTF-8, linked and >5 MB files
// are skipped. Every path must stay inside `root`. Changes files on this machine: only the dashboard's own page.
import { statSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { gitGrepFiles, type SearchOpts } from '../../utils/git'

export default defineEventHandler(async (event) => {
  requireDashboardOrigin(event)
  const b = await readBody<Record<string, unknown>>(event) ?? {}
  const root = codePath(b.root)
  try { if (!statSync(root).isDirectory()) throw new Error('') } catch { throw createError({ statusCode: 404, statusMessage: 'Folder not found' }) }
  const query = String(b.q ?? '')
  if (!query.trim()) throw createError({ statusCode: 400, statusMessage: 'Nothing to search for' })
  if (query.length > 500) throw createError({ statusCode: 400, statusMessage: 'Search text too long' })
  if (typeof b.replace !== 'string' || b.replace.length > 10_000) throw createError({ statusCode: 400, statusMessage: 'No replacement text' })
  const o: SearchOpts = { regex: b.regex === true, caseSensitive: b.case === true, word: b.word === true }
  const re = searchRegExp(query, o, 'g')
  // "x*" or "^" alone would replace "between" every character or line: refused.
  if (re.test('')) throw createError({ statusCode: 400, statusMessage: 'The search matches empty text: nothing is replaced' })
  re.lastIndex = 0

  let rels: string[]
  let maxBytes: number | undefined
  if (Array.isArray(b.files)) rels = b.files.map(String).slice(0, 5000)
  else {
    const fromGit = await gitGrepFiles(root, query, o)
    rels = fromGit ?? walkFiles(root).files
    if (!fromGit) maxBytes = 1024 * 1024
  }
  const base = (root.endsWith(sep) ? root : root + sep).toLowerCase()
  const paths = rels.map((rel) => {
    const abs = resolve(root, rel)
    if (!abs.toLowerCase().startsWith(base)) throw createError({ statusCode: 400, statusMessage: `Outside the folder: ${rel}` })
    return abs
  })
  let files = 0
  let replacements = 0
  let skipped = 0
  for (const abs of paths) {
    const n = replaceInFile(abs, re, b.replace, o.regex, maxBytes)
    if (n < 0) skipped++
    else if (n > 0) { files++; replacements += n }
  }
  return { files, replacements, skipped }
})
