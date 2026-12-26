// The code panel: open, save and list files on this machine, like an IDE. Read on demand and never stored.
// Reading needs the dashboard's own page (requireDashboardRead), saving its origin (requireDashboardOrigin).
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

const MAX_BYTES = 5 * 1024 * 1024
// Skipped in the tree: version control internals and dependency folders.
const SKIP = new Set(['.git', 'node_modules'])

// WSL distros on this machine (\\wsl.localhost\<distro>\…, \\wsl$\<distro>\…): served locally by WSL, no sign-in to another
// computer. Also what a drive mapped onto a WSL folder (Z: → \\wsl.localhost\Ubuntu\…) points at.
const WSL_UNC = /^\\\\(?:wsl\.localhost|wsl\$)\\[^\\]+(?:\\|$)/i

/** A path on another computer (\\host\share, also as \\?\UNC\…), WSL excepted: only looking at it makes Windows sign in there. */
export const isNetworkPath = (p: string) => process.platform === 'win32' && /^[\\/]{2}/.test(p) && !WSL_UNC.test(resolve(p)) && !/^\\\\[?.]\\[a-z]:/i.test(resolve(p))
/** Is there a link on the way to `p` that leads to another computer? Read from the top down, so none is followed first. */
export function linksToNetwork(p: string): boolean {
  if (process.platform !== 'win32') return false
  const up = dirname(p)
  if (up !== p && linksToNetwork(up)) return true
  try { return lstatSync(p).isSymbolicLink() && isNetworkPath(readlinkSync(p)) } catch { return false }
}

/** An absolute local path, normalised. Other network paths are refused: opening one would make Windows sign in to that
 *  server. "Z:" (a drive root) becomes "Z:\", WSL's "/mnt/c/…" becomes "C:\…". */
export function codePath(input: unknown): string {
  let raw = String(input ?? '').trim().replace(/^"|"$/g, '')
  if (!raw || raw.includes('\0')) throw createError({ statusCode: 400, statusMessage: 'No path given' })
  if (process.platform === 'win32') {
    raw = raw.replace(/^\/mnt\/([a-zA-Z])(?=\/|$)/, (_, d: string) => `${d.toUpperCase()}:`)
    if (/^[a-zA-Z]:$/.test(raw)) raw += '\\'
  }
  if (/^[\\/]{2}/.test(raw)) {
    // Checked after resolving, so "..", "\\?\" and "\\.\" forms can't reach anything but a WSL distro.
    const p = resolve(raw)
    if (!WSL_UNC.test(p)) throw createError({ statusCode: 400, statusMessage: 'Network paths are not opened (WSL paths are)' })
    return p
  }
  if (!isAbsolute(raw)) throw createError({ statusCode: 400, statusMessage: 'The path must be absolute' })
  const p = resolve(raw)
  if (linksToNetwork(p)) throw createError({ statusCode: 400, statusMessage: 'This path leads to another computer through a link: not opened' })
  return p
}

const hashOf = (buf: Buffer) => createHash('sha1').update(buf).digest('hex')

export interface CodeFile { path: string, content: string, hash: string, mtime: number, size: number, eol: 'lf' | 'crlf', bom: boolean }

export function readCode(path: string): CodeFile {
  let st
  try { st = statSync(path) } catch { throw createError({ statusCode: 404, statusMessage: 'File not found' }) }
  if (st.isDirectory()) throw createError({ statusCode: 400, statusMessage: 'That is a folder' })
  if (st.size > MAX_BYTES) throw createError({ statusCode: 413, statusMessage: `Too large to open here (${Math.round(st.size / 1048576)} MB; up to 5 MB)` })
  const buf = readFileSync(path)
  // A NUL byte early on: binary (images, archives…), not text.
  if (buf.subarray(0, 8000).includes(0)) throw createError({ statusCode: 415, statusMessage: 'Binary file: not shown as text' })
  const bom = buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF
  const text = buf.toString('utf8', bom ? 3 : 0)
  const crlf = (text.match(/\r\n/g)?.length ?? 0)
  const lf = (text.match(/\n/g)?.length ?? 0) - crlf
  return { path, content: text, hash: hashOf(buf), mtime: st.mtimeMs, size: st.size, eol: crlf > lf ? 'crlf' : 'lf', bom }
}

/** Has the file changed since `hash` was read? Cheap enough to poll: stat first, hash only when the time moved. */
export function codeStat(path: string): { mtime: number, size: number, hash: string } | null {
  try {
    const st = statSync(path)
    if (st.isDirectory() || st.size > MAX_BYTES) return null
    return { mtime: st.mtimeMs, size: st.size, hash: hashOf(readFileSync(path)) }
  } catch {
    return null
  }
}

/** Save from the editor. Refused when the file changed on disk since it was opened (Claude may have edited it),
 *  unless `force`. Line endings and a byte-order mark are written back as the file had them. */
export function writeCode(path: string, content: unknown, baseHash: unknown, opts: { eol?: unknown, bom?: unknown, force?: unknown }) {
  if (typeof content !== 'string') throw createError({ statusCode: 400, statusMessage: 'No content' })
  const text = opts.eol === 'crlf' ? content.replace(/\r?\n/g, '\r\n') : content.replace(/\r\n/g, '\n')
  const buf = Buffer.concat([opts.bom ? Buffer.from([0xEF, 0xBB, 0xBF]) : Buffer.alloc(0), Buffer.from(text, 'utf8')])
  if (buf.length > MAX_BYTES) throw createError({ statusCode: 413, statusMessage: 'Too large to save here (up to 5 MB)' })
  if (existsSync(path)) {
    if (statSync(path).isDirectory()) throw createError({ statusCode: 400, statusMessage: 'That is a folder' })
    if (!opts.force && hashOf(readFileSync(path)) !== baseHash) {
      throw createError({ statusCode: 409, statusMessage: 'The file changed on disk since you opened it' })
    }
  } else if (!opts.force) {
    throw createError({ statusCode: 409, statusMessage: 'The file no longer exists' })
  }
  writeFileSync(path, buf)
  const st = statSync(path)
  return { hash: hashOf(buf), mtime: st.mtimeMs, size: st.size }
}

/** A file named without its folder ("posts.txt"): in the project's folder, else where the project's chats last wrote
 *  files (the file itself, then one beside those files), else the only file of the project with that name, else in a folder
 *  the project's chats went to with `cd` (work outside the project, newest first). Null when it is in none of them. */
export async function findNamed(rootIn: unknown, refIn: unknown): Promise<string | null> {
  const root = codePath(rootIn)
  const ref = String(refIn ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '')
  if (!ref || ref.length > 300 || isAbsolute(ref) || ref.includes(':')) return null
  const file = (p: string) => { try { const f = codePath(p); return statSync(f).isFile() ? f : null } catch { return null } }
  const here = file(join(root, ref))
  if (here || ref.split('/').includes('..')) return here
  const project = root.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const written = (useDb().prepare(`SELECT f.path, MAX(f.ts) AS ts FROM files_changed f JOIN sessions s ON s.id = f.session_id
    WHERE s.project_id = ? GROUP BY f.path ORDER BY ts DESC LIMIT 2000`).all(project) as { path: string }[]).map(r => r.path.replace(/\\/g, '/'))
  const end = `/${ref.toLowerCase()}`
  const folders = [...new Set(written.map(p => p.slice(0, p.lastIndexOf('/'))))].slice(0, 200)
  for (const p of [...written.filter(p => p.toLowerCase().endsWith(end)), ...folders.map(d => `${d}/${ref}`)]) {
    const f = file(p)
    if (f) return f
  }
  const same = (await projectFiles(root)).files.filter(p => `/${p}`.toLowerCase().endsWith(end)).slice(0, 100).map(p => file(join(root, p))).filter(f => f !== null)
  if (same.length === 1) return same[0]!
  const commands = useDb().prepare(`SELECT t.input_summary AS cmd FROM tool_calls t JOIN sessions s ON s.id = t.session_id
    WHERE s.project_id = ? AND t.tool_name IN ('Bash', 'PowerShell') ORDER BY t.started_at DESC LIMIT 2000`).all(project) as { cmd: string | null }[]
  for (const d of [...new Set(commands.flatMap(c => cdFolders(c.cmd ?? '')))].slice(0, 100)) {
    const f = file(`${d}/${ref}`)
    if (f) return f
  }
  return null
}

/** The absolute folders a shell command goes to with cd; Git Bash's /c/… as C:/…. */
export function cdFolders(command: string): string[] {
  return [...command.matchAll(/(?:^|[;&|(\n])\s*(?:cd|pushd|Set-Location)\s+(?:"([^"\n]+)"|'([^'\n]+)'|([^\s;&|)"']+))/gi)]
    .map(m => (m[1] ?? m[2] ?? m[3])!.replace(/\\/g, '/').replace(/\/+$/, ''))
    .map(d => process.platform === 'win32' ? d.replace(/^\/([a-z])(?=\/)/i, (_, l: string) => `${l.toUpperCase()}:`) : d)
    .filter(d => isAbsolute(d))
}

export interface TreeEntry { name: string, dir: boolean }
/** One folder level for the tree (folders first), loaded as folders are opened. */
export function listDir(path: string): TreeEntry[] {
  let entries
  try { entries = readdirSync(path, { withFileTypes: true }) } catch { throw createError({ statusCode: 404, statusMessage: 'Folder not found' }) }
  return entries
    .filter(e => !SKIP.has(e.name))
    .map(e => ({ name: e.name, dir: e.isDirectory() || (e.isSymbolicLink() && isDirSafe(join(path, e.name))) }))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
    .slice(0, 5000)
}
function isDirSafe(p: string) {
  try { return !isNetworkPath(readlinkSync(p)) && statSync(p).isDirectory() } catch { return false }
}

// Go to file and Search in files outside a git repository: every file under `root`, relative, skipping dependency and
// build folders. Up to WALK_MAX.
const WALK_SKIP = new Set(['.git', 'node_modules', '.output', '.output-next', '.output-old', '.nuxt', 'dist', 'build', 'vendor', '__pycache__', '.venv', '.next', 'target'])
export const WALK_MAX = 50_000
export function walkFiles(root: string): { files: string[], truncated: boolean } {
  const files: string[] = []
  const stack = ['']
  while (stack.length) {
    const rel = stack.pop()!
    let entries
    try { entries = readdirSync(join(root, rel), { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      if (WALK_SKIP.has(e.name)) continue
      const p = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) stack.push(p)
      else files.push(p)
      if (files.length >= WALK_MAX) return { files, truncated: true }
    }
  }
  return { files, truncated: false }
}

const listed = new Map<string, { at: number, files: string[], truncated: boolean }>()
/** Every file under `root`, relative to it. In a git repository: what git lists (ignored files left out, like VS Code);
 *  elsewhere a walk that skips .git, node_modules and build output. Up to WALK_MAX paths, cached 20 s per folder. */
export async function projectFiles(root: string): Promise<{ files: string[], truncated: boolean }> {
  const key = root.toLowerCase()
  const hit = listed.get(key)
  if (hit && Date.now() - hit.at < 20_000) return { files: hit.files, truncated: hit.truncated }
  const fromGit = await gitListFiles(root)
  const r = fromGit ? { files: fromGit.slice(0, WALK_MAX), truncated: fromGit.length > WALK_MAX } : walkFiles(root)
  listed.set(key, { at: Date.now(), ...r })
  if (listed.size > 20) listed.delete(listed.keys().next().value!)
  return r
}

/** Search in files' pattern as a JavaScript RegExp: text or a regular expression, whole word, case. 400 when it isn't
 *  a valid regular expression. */
export function searchRegExp(query: string, o: { regex: boolean, caseSensitive: boolean, word: boolean }, flags = ''): RegExp {
  try {
    const src = o.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(o.word ? `\\b(?:${src})\\b` : src, flags + (o.caseSensitive ? '' : 'i'))
  } catch (e: any) {
    throw createError({ statusCode: 400, statusMessage: `Not a valid regular expression: ${e.message}` })
  }
}

const utf8 = new TextDecoder('utf-8', { fatal: true })
/** Replace in files: every match of `re` (global) in one file, line by line like the search (a match never spans
 *  lines), the line endings and a byte-order mark kept. `groups`: the replacement may use $1, $& (regular expression
 *  on), else it is taken literally. Returns the number replaced; -1 = skipped (missing, a link, too large, binary or
 *  not UTF-8: writing it back would change bytes we didn't mean to). */
export function replaceInFile(path: string, re: RegExp, replacement: string, groups: boolean, maxBytes = MAX_BYTES): number {
  let st
  try { st = lstatSync(path) } catch { return -1 }
  if (!st.isFile() || st.size > maxBytes) return -1
  const buf = readFileSync(path)
  if (buf.subarray(0, 8000).includes(0)) return -1
  const bom = buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF
  let text: string
  try { text = utf8.decode(buf.subarray(bom ? 3 : 0)) } catch { return -1 }
  let n = 0
  const out = text.replace(/[^\r\n]+/g, (line) => {
    const m = line.match(re)
    if (!m) return line
    n += m.length
    return groups ? line.replace(re, replacement) : line.replace(re, () => replacement)
  })
  if (out === text) return 0 // no match, or each replaced by itself
  writeFileSync(path, Buffer.concat([bom ? Buffer.from([0xEF, 0xBB, 0xBF]) : Buffer.alloc(0), Buffer.from(out, 'utf8')]))
  return n
}
