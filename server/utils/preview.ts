// Rendered previews of files Claude made (HTML mockups, SVG, images, PDF, video) for the code panel and the gallery.
// Served at /preview/<token>/<path inside a folder>: the token stands for one folder (a project, or the file's own
// folder), so a mockup's relative links (style.css, other pages) work and nothing outside that folder is reachable.
// Tokens are random, made per server run, and handed out only to the dashboard page (requireDashboardRead).
// Every response but a PDF carries a CSP sandbox: the page runs in an opaque origin, so its scripts can't call the
// dashboard's API (Origin "null", Sec-Fetch-Site cross-site) or read its storage. Chrome won't show a PDF under a
// sandbox; its viewer runs apart from the page anyway.
import { randomBytes } from 'node:crypto'
import { realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'

const tokens = new Map<string, string>() // token → folder
const byRoot = new Map<string, string>() // lowercased folder → token
const MAX = 500

function tokenFor(root: string): string {
  const key = root.toLowerCase()
  const have = byRoot.get(key)
  if (have) return have
  const t = randomBytes(16).toString('hex')
  tokens.set(t, root)
  byRoot.set(key, t)
  if (tokens.size > MAX) {
    const [old, oldRoot] = tokens.entries().next().value as [string, string]
    tokens.delete(old)
    byRoot.delete(oldRoot.toLowerCase())
  }
  return t
}

const inside = (root: string, file: string) => {
  const rel = relative(root, file)
  return !!rel && !rel.startsWith('..') && !isAbsolute(rel)
}

/** The preview URL of an absolute file path; `root` (a project folder) when the file is inside it, else its own folder. */
export function previewUrl(file: string, root?: string | null): string {
  const base = root && inside(resolve(root), file) ? resolve(root) : dirname(file)
  const rel = relative(base, file).split(sep).map(encodeURIComponent).join('/')
  return `/preview/${tokenFor(base)}/${rel}`
}

/** "/preview/<token>/<rest>" → the file on disk, or null (unknown token, outside the folder). A folder gives its index.html. */
export function previewFile(token: string, rest: string): string | null {
  const root = tokens.get(token)
  if (!root || rest.includes('\0')) return null
  const file = resolve(root, rest)
  if (file !== root && !file.toLowerCase().startsWith(root.toLowerCase().replace(/[\\/]*$/, sep))) return null
  if (linksToNetwork(file)) return null
  // A link in the folder may lead out of it.
  try {
    if (relative(realpathSync(root), realpathSync(file)).split(sep)[0] === '..' || isAbsolute(relative(realpathSync(root), realpathSync(file)))) return null
  } catch {}
  try {
    return statSync(file).isDirectory() ? resolve(file, 'index.html') : file
  } catch {
    return file
  }
}

export const PREVIEW_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8',
  csv: 'text/plain; charset=utf-8', xml: 'text/xml; charset=utf-8', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', wasm: 'application/wasm', pdf: 'application/pdf',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json'
}
