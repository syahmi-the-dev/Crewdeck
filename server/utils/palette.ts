// Default project colours from an optional palette file (OBSERVER_PROJECT_PALETTE): a JSON whose `repos[]` have `name`
// (the repository folder) and `mermaid_color`.
// A project whose folder name matches a repo there gets that colour unless one was chosen on Projects; any other
// project gets an automatic colour (below).
import { readFileSync, statSync } from 'node:fs'
import { useDb } from './db'
import { isBackgroundProject } from './views'

const FILE = process.env.OBSERVER_PROJECT_PALETTE || ''
const HEX = /^#[0-9a-f]{6}$/i
let cache: { mtime: number, colors: Map<string, string> } | null = null

function colors(): Map<string, string> {
  let mtime: number
  try { mtime = statSync(FILE).mtimeMs } catch { return new Map() }
  if (cache?.mtime === mtime) return cache.colors
  const map = new Map<string, string>()
  try {
    const repos = JSON.parse(readFileSync(FILE, 'utf8'))?.repos
    if (Array.isArray(repos)) for (const r of repos) if (typeof r?.name === 'string' && HEX.test(r?.mermaid_color ?? '')) map.set(r.name.toLowerCase(), r.mermaid_color.toLowerCase())
  } catch { /* unreadable or half-written: no palette until it parses */ }
  cache = { mtime, colors: map }
  return map
}

/** The palette colour of a project folder name, or null. */
export function paletteColor(folderName: string | null | undefined): string | null {
  return folderName ? colors().get(folderName.toLowerCase()) ?? null : null
}

export function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && HEX.test(v)
}

// ---------- automatic colours ----------
// A project with no colour chosen and none in the palette gets one picked here and stored in projects.color (the
// owner changes it on Projects), so it stays the same across restarts. It starts at a random hue and steps by the
// golden angle until the hue is at least MIN_GAP degrees from every colour other projects already show.
const MIN_GAP = 24

function hue(hex: string): number | null {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  if (d < 0.15) return null // grey-ish: no hue to clash with
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h * 60 + 360) % 360
}

function hslHex(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, '0')
  return `#${f(0)}${f(8)}${f(4)}`
}

/** A colour whose hue is far from every hue in `used` (`#rrggbb` list). */
export function distinctColor(used: string[], start = Math.random() * 360): string {
  const taken = used.map(hue).filter((h): h is number => h !== null)
  const gap = (h: number) => Math.min(360, ...taken.map(t => Math.min(Math.abs(h - t), 360 - Math.abs(h - t))))
  let best = start, bestGap = -1
  for (let i = 0; i < 48; i++) {
    const h = (start + i * 137.508) % 360
    const g = gap(h)
    if (g >= MIN_GAP) { best = h; break }
    if (g > bestGap) { best = h; bestGap = g }
  }
  return hslHex(best, 0.7, 0.45)
}

function shownColors(): string[] {
  const rows = useDb().prepare("SELECT id, name, color FROM projects WHERE id <> 'unknown'").all() as { id: string, name: string, color: string | null }[]
  return rows.filter(r => !isBackgroundProject(r.id)).map(r => r.color ?? paletteColor(r.name)).filter((c): c is string => !!c)
}

/** Give the project an automatic colour when it has none of its own or from the palette. Background folders get none.
 *  `avoid`: colours to keep away from too (the one being replaced). */
export function ensureProjectColor(id: string, name: string, avoid: string[] = []) {
  if (id === 'unknown' || isBackgroundProject(id) || paletteColor(name)) return
  const db = useDb()
  if ((db.prepare('SELECT color FROM projects WHERE id = ?').get(id) as { color: string | null } | undefined)?.color !== null) return
  db.prepare('UPDATE projects SET color = ? WHERE id = ? AND color IS NULL').run(distinctColor([...shownColors(), ...avoid]), id)
}

/** Server start: colour every existing project that has none yet (most recently active first). */
export function assignProjectColors() {
  const rows = useDb().prepare('SELECT id, name FROM projects WHERE color IS NULL ORDER BY last_activity_at DESC').all() as { id: string, name: string }[]
  for (const r of rows) ensureProjectColor(r.id, r.name)
}
