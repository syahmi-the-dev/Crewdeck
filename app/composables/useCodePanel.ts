/** The code panel (left side): which file is open, the lines to point at, and the folder its tree starts from
 *  (the session's working folder). `open()` takes a path as Claude writes it, relative or absolute, with an optional
 *  ":line" or ":start-end". */
/** `ref`: the path as written, when it was relative (it may lie outside the session's folder: /api/code/find). */
export interface CodeTarget { path: string, from: number | null, to: number | null, ref?: string }

export function useCodePanel() {
  const state = useState('code-panel', () => ({ open: false, root: '' as string, target: null as CodeTarget | null, seq: 0 }))

  function open(ref: string, root?: string | null) {
    const parsed = parseCodeRef(ref)
    if (!parsed) return
    if (root) state.value.root = root
    const base = root || state.value.root
    const path = absolutePath(parsed.path, base)
    state.value.target = { ...parsed, path, ref: path === parsed.path.replace(/\\/g, '/') ? undefined : parsed.path }
    state.value.open = true
    state.value.seq++
  }
  function openFolder(root: string) {
    state.value.root = root
    state.value.open = true
  }
  return { state, open, openFolder, close: () => { state.value.open = false } }
}

/** "src/a.ts:12-30", "C:\x\a.php:7", "a.vue#L4-L9" → path and line range. Null when it doesn't look like a file. */
export function parseCodeRef(ref: string): CodeTarget | null {
  let s = ref.trim().replace(/^file:\/\/\/?/i, '').replace(/^["'`]|["'`]$/g, '')
  try { s = decodeURIComponent(s) } catch {}
  const m = /^(.*?)(?::(\d+)(?:[-:](\d+))?|#L(\d+)(?:-L?(\d+))?)?$/.exec(s)
  if (!m || !m[1]) return null
  const from = Number(m[2] ?? m[4]) || null
  const to = Number(m[3] ?? m[5]) || from
  return { path: m[1], from, to: to && from && to >= from ? to : from }
}

/** Relative paths are taken from the session's folder; "/c/x" (Git Bash) becomes "C:/x". */
export function absolutePath(p: string, base: string): string {
  let path = p.replace(/\\/g, '/')
  // Only for a session on Windows: elsewhere "/c/x" is a real folder.
  const bash = !/^\/[^/]/.test(base) && /^\/([a-zA-Z])\/(.*)$/.exec(path)
  if (bash) path = `${bash[1]!.toUpperCase()}:/${bash[2]}`
  if (/^[a-zA-Z]:\//.test(path) || path.startsWith('/')) return path
  const b = base.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = `${b}/${path.replace(/^\.\//, '')}`.split('/')
  const out: string[] = []
  for (const part of parts) {
    if (part === '..') out.pop()
    else if (part !== '.') out.push(part)
  }
  return out.join('/')
}

/** Text that reads as a file reference: has a folder separator or a known code/text extension. */
const EXT = /\.(?:[cm]?[jt]sx?|vue|php|py|rb|go|rs|java|kt|cs|cpp|cc|c|h|hpp|swift|scala|sql|sh|ps1|bat|cmd|json|jsonc|ya?ml|toml|ini|env|xml|html?|css|scss|less|md|mdx|txt|lock|csv|graphql|proto|dockerfile|gradle|blade\.php|twig|svelte|astro|conf|config|properties|log|png|jpe?g|gif|webp|svg|mp4|webm|mov|mp3|wav|pdf|glb)$/i
/** A full path may hold spaces ("C:\Users\Jo Doe\a.txt"); a command line ("C:\x\node.exe a.js") is not a path. */
const FULL_PATH = /^(?:[a-z]:[\\/]|\/(?:Users|Volumes|home)\/)(?!.*(?:\.(?:exe|cmd|bat|com)\s|\s[-/]|\s[a-z]:[\\/]|["<>|*?]))/i
export function looksLikeFile(text: string): boolean {
  const t = parseCodeRef(text)?.path ?? ''
  if (!t || t.length > 300 || (/\s/.test(t) && !FULL_PATH.test(t)) || /^[a-z]+:\/\//i.test(t) || t.startsWith('@')) return false
  const name = t.split(/[\\/]/).pop() ?? ''
  return EXT.test(name) || name === '.env' || name.startsWith('.env.') || (/[\\/]/.test(t) && /\.\w{1,10}$/.test(name))
}

/** Toolbar button and hotkey: close the code panel, or open it at `path` (the active session's folder). */
export function toggleCodePanel(path: string | null) {
  const p = useCodePanel()
  if (p.state.value.open) p.close()
  else if (path) p.openFolder(path)
  else p.state.value.open = true
}
