// The code panel's Git view: read-only. Lists the current branch's latest commits (plus uncommitted changes), the files
// changed across a selection of them as one combined diff (like a merge request: per file, not per commit), and one
// file's diff. Only `git log`, `status`, `diff`, `ls-files` and `rev-parse` run: nothing here writes to the repository.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve as absolute } from 'node:path'

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const REV = /^(?:[0-9a-f]{7,40}|worktree)$/
const MAX_DIFF = 4 * 1024 * 1024

// Looking at a repository must not run what it brings: its .git/config can name programs (a file monitor, filters, a
// signature checker, a transport for missing objects), its .git/hooks holds more, and a folder can pose as a bare
// repository. quotepath=off keeps non-ASCII names readable.
const SAFE = ['-c', 'core.quotepath=off', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'safe.bareRepository=explicit',
  '-c', 'log.showSignature=false']
const ENV: NodeJS.ProcessEnv = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }

const OUTSIDE = /^[\\/]{2}(?!wsl(?:\.localhost|\$)[\\/])/i // \\host\share, also with / or mixed; WSL is on this computer
const textOf = (file: string) => { try { return readFileSync(file, 'utf8') } catch { return '' } }
/** A config file with a path to another computer, or one that includes a file with such a path. A remote's address is only text here. */
function configLeadsOutside(file: string, depth = 0): boolean {
  if (depth > 5) return true
  return textOf(file).replace(/\\\r?\n/g, '').split('\n').some((line) => {
    const [, key, raw] = /^\s*(?:\[[^\]]*\]\s*)?([\w-]+)\s*=(.*)/.exec(line) ?? []
    if (!key || /^(push)?url$/i.test(key)) return false
    const value = raw!.replace(/"/g, '').trim()
    if (OUTSIDE.test(value)) return true
    return /^path$/i.test(key) && !value.startsWith('~') && configLeadsOutside(absolute(dirname(file), value), depth + 1)
  })
}
/** Would git open a file of another computer (Windows then signs in there) because the repository says so? */
export function leadsOutside(root: string): boolean {
  let dir = absolute(root)
  while (!existsSync(join(dir, '.git'))) {
    if (dirname(dir) === dir) return false
    dir = dirname(dir)
  }
  const dirs = [join(dir, '.git')]
  if (!statSync(dirs[0]!).isDirectory()) { // a worktree or submodule: a file that points at the folder
    const to = textOf(dirs[0]!).replace(/^gitdir:\s*/, '').trim()
    if (OUTSIDE.test(to)) return true
    dirs[0] = absolute(dir, to)
  }
  const common = textOf(join(dirs[0]!, 'commondir')).trim()
  if (OUTSIDE.test(common)) return true
  if (common) dirs.push(absolute(dirs[0]!, common))
  return dirs.some(d => configLeadsOutside(join(d, 'config')) || configLeadsOutside(join(d, 'config.worktree'))
    || textOf(join(d, 'objects/info/alternates')).split('\n').some(l => OUTSIDE.test(l.replace(/"/g, '').trim())))
}

function git(root: string, args: string[], env = ENV): Promise<string> {
  if (leadsOutside(root)) return Promise.reject(new Error('This repository points at files on another computer'))
  return new Promise((resolve, reject) => {
    // No shell: git.exe gets the arguments as they are.
    execFile('git', ['-C', root, ...SAFE, ...args], { env, windowsHide: true, maxBuffer: MAX_DIFF * 2, timeout: 20_000 }, (err, out) => {
      if (err) reject(err)
      else resolve(out)
    })
  })
}

/** For the commands that read the working tree (status, diff): git would pass files through the filter programs the
 *  repository's own config names. Each one found is switched off, through the environment because a name may hold a "=".
 *  Files under such a filter (Git LFS set up in the repository only) may then show as changed. */
async function noFilters(top: string): Promise<NodeJS.ProcessEnv> {
  // Exit code 1 (none) rejects, hence the catch.
  const out = await git(top, ['config', '--null', '--show-scope', '--name-only', '--get-regexp', '^filter\\..*\\.(clean|process)$']).catch(() => '')
  const parts = out.split('\0')
  const names = new Set<string>()
  for (let i = 0; i + 1 < parts.length; i += 2) {
    if (parts[i] === 'local' || parts[i] === 'worktree') names.add(parts[i + 1]!.replace(/\.[^.]*$/, ''))
  }
  const env = { ...ENV }
  let n = 0
  for (const f of names) {
    for (const [k, v] of [['clean', ''], ['process', ''], ['required', 'false']]) {
      env[`GIT_CONFIG_KEY_${n}`] = `${f}.${k}`
      env[`GIT_CONFIG_VALUE_${n++}`] = v
    }
  }
  if (n) env.GIT_CONFIG_COUNT = String(n)
  return env
}

function folder(rootIn: unknown): string {
  const root = codePath(rootIn)
  if (!existsSync(root) || !statSync(root).isDirectory()) throw createError({ statusCode: 400, statusMessage: `Folder not found: ${root}` })
  return root
}
function rev(v: unknown): string {
  const s = String(v ?? '')
  if (!REV.test(s)) throw createError({ statusCode: 400, statusMessage: 'Not a commit hash' })
  return s
}
/** A path git printed, relative to the repository: no absolute paths, no climbing out. */
function relPath(v: unknown): string {
  const p = String(v ?? '').replace(/\\/g, '/')
  if (!p || p.startsWith('/') || /^[a-zA-Z]:/.test(p) || p.split('/').includes('..') || p.includes('\0')) throw createError({ statusCode: 400, statusMessage: 'Bad file path' })
  return p
}

// Each git call costs ~50 ms on Windows (more on a WSL path), so the repository root is remembered per folder, and
// results between two commits (they never change) are kept for repeat clicks.
const tops = new Map<string, string>()
async function toplevel(root: string): Promise<string | null> {
  const key = root.toLowerCase()
  const hit = tops.get(key)
  if (hit && existsSync(hit)) return hit
  const top = (await git(root, ['rev-parse', '--show-toplevel']).catch(() => '')).trim() || null
  if (top) tops.set(key, top)
  return top
}
/** The repository root of a folder, or null when it is not in one (New Chat's own-worktree option). */
export async function gitToplevel(dir: string): Promise<string | null> {
  try { return await toplevel(folder(dir)) } catch { return null }
}
async function repoTop(rootIn: unknown): Promise<string> {
  const top = await toplevel(folder(rootIn))
  if (!top) throw createError({ statusCode: 400, statusMessage: 'Not a git repository' })
  return top
}
const fixed = new Map<string, unknown>()
/** `make()` once per key while both ends are commits (`to` null = the working tree, which changes). */
async function once<T>(key: string, to: string | null, make: () => Promise<T>): Promise<T> {
  if (!to) return make()
  if (fixed.has(key)) return fixed.get(key) as T
  const v = await make()
  fixed.set(key, v)
  if (fixed.size > 100) fixed.delete(fixed.keys().next().value!) // shortcut: oldest-first eviction, not LRU
  return v
}

export interface GitCommit { hash: string, short: string, author: string, date: number, subject: string }

/** Is the folder in a repository; its branch, the newest `limit` commits of HEAD and whether anything is uncommitted. */
export async function gitLog(rootIn: unknown, limitIn: unknown) {
  const root = folder(rootIn)
  const limit = Math.min(500, Math.max(1, Number(limitIn) || 30))
  const top = await toplevel(root)
  if (!top) return { repo: false as const }
  const [branchOut, status, raw] = await Promise.all([
    git(top, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => ''),
    noFilters(top).then(env => git(top, ['status', '--porcelain', '--ignore-submodules=dirty'], env)).catch(() => ''),
    git(top, ['log', `-n${limit}`, '--format=%H%x1f%h%x1f%an%x1f%at%x1f%s%x1e', 'HEAD']).catch(() => ''), // empty repo: no HEAD
  ])
  const branch = branchOut.trim() || null
  const dirty = status.trim().length > 0
  const commits: GitCommit[] = raw.split('\x1e').map(r => r.trim()).filter(Boolean).map((r) => {
    const [hash, short, author, at, subject] = r.split('\x1f')
    return { hash: hash!, short: short!, author: maskTrim(author, 100) ?? '', date: Number(at) * 1000, subject: maskTrim(subject, 300) ?? '' }
  })
  return { repo: true as const, top, branch, dirty, commits }
}

/** The two ends of a selection: `from` is the oldest selected commit (its parent is the base), `to` the newest, or
 *  "worktree" for uncommitted changes. Only "worktree" selected: HEAD against the working tree. */
async function ends(top: string, fromIn: unknown, toIn: unknown): Promise<{ base: string, to: string | null }> {
  const from = rev(fromIn)
  const to = rev(toIn)
  if (from === 'worktree') return { base: 'HEAD', to: null }
  const parent = (await git(top, ['rev-parse', '--verify', '-q', `${from}^`]).catch(() => '')).trim()
  return { base: parent || EMPTY_TREE, to: to === 'worktree' ? null : to }
}

export interface GitFile { path: string, oldPath: string | null, status: string }

/** Files changed across the selection, as one combined diff. With uncommitted changes in it, new untracked files too. */
export async function gitFiles(rootIn: unknown, from: unknown, to: unknown): Promise<GitFile[]> {
  const top = await repoTop(rootIn)
  const [f, t] = [rev(from), rev(to)]
  return once(`files|${top}|${f}|${t}`, t === 'worktree' ? null : t, async () => listFiles(top, await ends(top, f, t)))
}
async function listFiles(top: string, e: { base: string, to: string | null }): Promise<GitFile[]> {
  const [out, untracked] = await Promise.all([
    noFilters(top).then(env => git(top, ['diff', '--name-status', '--no-ext-diff', '--ignore-submodules=dirty', '-M', '-z', e.base, ...(e.to ? [e.to] : [])], env)),
    e.to ? '' : git(top, ['ls-files', '--others', '--exclude-standard', '-z']).catch(() => ''),
  ])
  const parts = out.split('\0')
  const files: GitFile[] = []
  for (let i = 0; i < parts.length - 1;) {
    const status = parts[i++]!
    if (status.startsWith('R') || status.startsWith('C')) files.push({ status: status[0]!, oldPath: parts[i++]!, path: parts[i++]! })
    else files.push({ status: status[0]!, oldPath: null, path: parts[i++]! })
  }
  for (const p of untracked.split('\0').filter(Boolean)) files.push({ status: 'A', oldPath: null, path: p })
  return files.sort((a, b) => a.path.localeCompare(b.path))
}

/** One file's combined diff as the whole file: every line in order, each marked added, removed or unchanged. */
export async function gitDiff(rootIn: unknown, from: unknown, to: unknown, pathIn: unknown, oldPathIn: unknown) {
  const top = await repoTop(rootIn)
  const path = relPath(pathIn)
  const oldPath = oldPathIn ? relPath(oldPathIn) : null
  const [f, t] = [rev(from), rev(to)]
  return once(`diff|${top}|${f}|${t}|${oldPath}|${path}`, t === 'worktree' ? null : t, async () => fileDiff(top, await ends(top, f, t), path, oldPath))
}
async function fileDiff(top: string, e: { base: string, to: string | null }, path: string, oldPath: string | null) {
  // Only uncommitted changes can hold an untracked file.
  const tracked = e.to ? true : await git(top, ['ls-files', '--error-unmatch', '--', path]).then(() => true, () => false)
  // A new untracked file (only in "uncommitted"): all of it is added.
  if (!e.to && !tracked && !oldPath) {
    const abs = join(top, path)
    if (!existsSync(abs) || statSync(abs).size > MAX_DIFF) throw createError({ statusCode: 413, statusMessage: 'File too large or gone' })
    const lines = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').split('\n')
    if (lines.at(-1) === '') lines.pop()
    return { path, binary: false, text: lines.join('\n'), kinds: lines.map(() => 'add' as const) }
  }
  const out = await git(top, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '-M', '-U100000', e.base, ...(e.to ? [e.to] : []), '--', ...(oldPath ? [oldPath] : []), path], await noFilters(top))
  if (out.length > MAX_DIFF) throw createError({ statusCode: 413, statusMessage: 'Diff too large to show' })
  if (/^Binary files /m.test(out)) return { path, binary: true, text: '', kinds: [] }
  const lines: string[] = []
  const kinds: ('add' | 'del' | null)[] = []
  let inHunk = false
  for (const l of out.replace(/\r\n/g, '\n').split('\n')) {
    if (l.startsWith('@@')) { inHunk = true; continue }
    if (!inHunk || l.startsWith('\\')) continue // "\ No newline at end of file"
    const c = l[0]
    if (c !== '+' && c !== '-' && c !== ' ') continue
    lines.push(l.slice(1))
    kinds.push(c === '+' ? 'add' : c === '-' ? 'del' : null)
  }
  return { path, binary: false, text: lines.join('\n'), kinds }
}

/** Quick open (Ctrl+P): the files under `root` git knows of, tracked and untracked, without ignored ones, relative to
 *  `root`. Null when `root` is not in a repository. */
export async function gitListFiles(root: string): Promise<string[] | null> {
  if (!(await toplevel(root))) return null
  const out = await git(root, ['ls-files', '-co', '--exclude-standard', '-z']).catch(() => null)
  return out === null ? null : out.split('\0').filter(Boolean)
}

export interface SearchOpts { regex: boolean, caseSensitive: boolean, word: boolean }
export interface SearchHit { path: string, line: number, col: number, text: string }
/** Search in files (Ctrl+Shift+F): `git grep` over tracked and untracked files under `root` (ignored ones left out),
 *  paths relative to `root`. Null when `root` is not in a repository. At most `max` hits, 50 per file. */
export async function gitGrep(root: string, query: string, o: SearchOpts, max: number): Promise<{ hits: SearchHit[], truncated: boolean } | null> {
  if (!(await toplevel(root))) return null
  const args = ['-C', root, ...SAFE, 'grep', '-n', '-I', '-z', '--column', '--untracked', '--no-color', '--max-count=50',
    o.regex ? '-P' : '-F', ...(o.caseSensitive ? [] : ['-i']), ...(o.word ? ['-w'] : []), '-e', query, '--', '.']
  const out = await new Promise<string>((resolve, reject) => {
    // Exit code 1 is "no match"; a too-large answer is cut by maxBuffer (then marked truncated).
    execFile('git', args, { env: ENV, windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 20_000 }, (err: any, stdout, stderr) => {
      if (err && err.code === 1) resolve('')
      else if (err && err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') resolve(String(stdout ?? ''))
      else if (err) reject(createError({ statusCode: 400, statusMessage: String(stderr || err.message).trim().split('\n')[0]!.replace(/^fatal: /, '') || 'Search failed' }))
      else resolve(stdout)
    })
  })
  const hits: SearchHit[] = []
  for (const row of out.split('\n')) {
    // -z: path \0 line \0 column \0 text
    const [path, line, col, ...rest] = row.split('\0')
    if (!path || !line || !rest.length) continue
    hits.push({ path, line: Number(line), col: Number(col), text: rest.join('\0').replace(/\r$/, '').slice(0, 400) })
    if (hits.length >= max) return { hits, truncated: true }
  }
  return { hits, truncated: false }
}

/** Gallery: new or changed files in the repository holding `cwd` (untracked included, ignored left out), absolute
 *  paths. Null when it is not a repository. Used after a shell call to find files a script made without naming them. */
export async function gitChangedFiles(cwd: string): Promise<string[] | null> {
  const top = await toplevel(cwd).catch(() => null)
  if (!top) return null
  const out = await git(top, ['status', '--porcelain', '-z', '--untracked-files=all', '--ignore-submodules=dirty'], await noFilters(top)).catch(() => '')
  const files: string[] = []
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const row = parts[i]!
    if (row.length < 4) continue
    const code = row.slice(0, 2)
    if (code[0] === 'R' || code[0] === 'C') i++ // a rename's old path follows
    if (code.includes('D')) continue
    files.push(`${top.replace(/\/+$/, '')}/${row.slice(3)}`)
    if (files.length >= 5000) break
  }
  return files
}

/** Replace across files: every file under `root` with a match (`git grep -l`, same options and file set as gitGrep),
 *  relative to `root`. Null when `root` is not in a repository. */
export async function gitGrepFiles(root: string, query: string, o: SearchOpts): Promise<string[] | null> {
  if (!(await toplevel(root))) return null
  const args = ['-C', root, ...SAFE, 'grep', '-l', '-I', '-z', '--untracked', '--no-color',
    o.regex ? '-P' : '-F', ...(o.caseSensitive ? [] : ['-i']), ...(o.word ? ['-w'] : []), '-e', query, '--', '.']
  const out = await new Promise<string>((resolve, reject) => {
    execFile('git', args, { env: ENV, windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 20_000 }, (err: any, stdout, stderr) => {
      if (err && err.code === 1) resolve('')
      else if (err) reject(createError({ statusCode: 400, statusMessage: String(stderr || err.message).trim().split('\n')[0]!.replace(/^fatal: /, '') || 'Search failed' }))
      else resolve(stdout)
    })
  })
  return out.split('\0').filter(Boolean)
}
