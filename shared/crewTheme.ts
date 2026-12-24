// A Crew theme: another character instead of the robots (ADR 0037). A theme is data only: theme.json and one or two .glb
// files (3D model + animations). This file says what a good one is; the server checks before it installs, and
// `node scripts/crew-theme.mjs <folder>` checks the same for the person who makes one. No imports: it runs anywhere.

/** What a character can be asked to act out. Sessions: the first nine. Subagents: thinking, needs_approval, failed and the last six. */
export const CREW_STATES = [
  'thinking', 'running_tool', 'waiting_subagent', 'needs_approval', 'your_turn', 'failed', 'unresponsive', 'idle', 'ended',
  'planning', 'typing', 'hammering', 'searching', 'completed', 'stopped'
] as const
export type CrewState = typeof CREW_STATES[number]

/** A state without its own animation borrows one: the first of these that has one. */
export const CREW_FALLBACK: Record<CrewState, CrewState[]> = {
  thinking: ['idle'], running_tool: ['typing', 'hammering', 'searching', 'planning', 'thinking', 'idle'], waiting_subagent: ['thinking', 'idle'],
  needs_approval: ['your_turn', 'idle'], your_turn: ['completed', 'idle'], failed: ['unresponsive', 'idle'], unresponsive: ['ended', 'idle'], idle: ['ended', 'thinking'], ended: ['stopped', 'idle'],
  planning: ['running_tool', 'thinking', 'idle'], typing: ['running_tool', 'thinking', 'idle'], hammering: ['running_tool', 'thinking', 'idle'], searching: ['running_tool', 'thinking', 'idle'],
  completed: ['your_turn', 'idle'], stopped: ['ended', 'idle']
}

export const CREW_LIMITS = { fileMb: 10, triangles: 60_000, nodes: 500, clips: 100, joints: 200, images: 8, imageSize: 2048, parts: 500, morph: 1_000_000, channels: 20_000, jsonKb: 64, soundKb: 300 }
/** When a chat makes a sound (only if the user turned sounds on). */
export const CREW_SOUNDS = ['needs_approval', 'your_turn', 'failed'] as const

export interface CrewAnimations { [state: string]: string[] }
export interface CrewManifest {
  format: 1
  name: string
  author: string
  licence: string
  description: string
  captain: string
  /** Another character for subagents; without it they are small captains. */
  helper: string | null
  /** 'cartoon': three flat tones and an ink outline, like the robots. 'as made': the materials of the file. */
  style: 'cartoon' | 'as made'
  animations: CrewAnimations
  helperAnimations: CrewAnimations
  /** Animations that play once and stay in their last pose. */
  once: string[]
  /** How the character sits in its circle. */
  view: { zoom: number, x: number, y: number, turn: number }
  helperView: { zoom: number, x: number, y: number, turn: number }
  /** Status → sound file (CREW_SOUNDS); one that is left out plays Crewdeck's own notes. */
  sounds: Record<string, string>
}
export interface GlbInfo { clips: string[], triangles: number }
export interface CrewCheck { manifest: CrewManifest | null, problems: string[], warnings: string[] }

/** A theme as the dashboard sees it. */
export interface CrewTheme extends CrewManifest {
  id: string
  /** Changes with every install, so the browser never shows an old file. */
  version: string
  repo: string | null
  folder: string | null
  commit: string | null
  warnings: string[]
}
/** An entry of crew-themes.json. Name and author can be left out: they follow from the address (`crewRepo`). */
export interface CrewListEntry { name: string, author: string, description: string, licence: string, repo: string, commit: string }
/** Who acts for whom: a theme's id, '' = the robots that come with Crewdeck, CREW_RANDOM = each agent its own. The two may differ. */
export interface CrewChoice { captain: string, bolt: string }
export const CREW_RANDOM = 'random' // never the id of a theme: those have a "--"
/**
 * Random: which of `ids` acts for the agent `who`. Nothing is stored: the same agent always gets the same one, in every window, and
 * installing or removing a theme changes only the agents that go to it or had it.
 */
export function crewDraw(who: string, ids: string[]): string {
  const score = (id: string) => { // FNV-1a, stirred at the end so that similar ids end far apart
    let h = 0x811C9DC5
    for (const c of `${who}|${id}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193)
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B)
    return (h ^ (h >>> 13)) >>> 0
  }
  return ids.reduce((best, id) => (score(id) > score(best) ? id : best))
}
export interface CrewThemes {
  current: CrewChoice
  installed: CrewTheme[]
  list: (CrewListEntry & { id: string, installed: boolean, update: boolean })[]
}

const REPO_NAME = /^([A-Za-z0-9][A-Za-z0-9-]{0,38})\/crewdeck-theme-([a-z0-9]+(?:-[a-z0-9]+)*)$/
/**
 * The agreed name of a theme's repository: `crewdeck-theme-<name>`, small letters and digits, words joined with "-".
 * "someone/crewdeck-theme-space-cats" → { author: 'someone', name: 'Space Cats' }; null = another name. The theme list takes only
 * agreed names; installing from an address takes any.
 */
export function crewRepo(repo: string): { author: string, name: string } | null {
  const m = REPO_NAME.exec(repo)
  return m && { author: m[1]!, name: m[2]!.split('-').map(w => w[0]!.toUpperCase() + w.slice(1)).join(' ') }
}

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
const GLB_NAME = /^[A-Za-z0-9_-]{1,60}\.glb$/
const SOUND_NAME = /^[A-Za-z0-9_-]{1,60}\.(mp3|ogg|wav)$/

/** theme.json. Reads only what it knows; `problems` stop the install. */
export function checkManifest(text: string): CrewCheck {
  const problems: string[] = []
  const warnings: string[] = []
  let raw: any
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')) } catch (e: any) { return { manifest: null, problems: [`theme.json is not valid JSON: ${e.message}`], warnings } }
  if (!isObject(raw)) return { manifest: null, problems: ['theme.json must be an object: { "format": 1, … }'], warnings }
  if (raw.format !== 1) problems.push(typeof raw.format === 'number' && raw.format > 1 ? `theme.json has format ${raw.format}: this theme needs a newer Crewdeck` : 'theme.json needs "format": 1')
  // Shown as text in the menu: one line, no control or direction characters.
  const line = (key: string, max: number, required: boolean) => {
    const v = raw[key]
    const s = typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim() : ''
    if (!s && required) problems.push(`theme.json needs "${key}"`)
    if (s.length > max) problems.push(`"${key}" is longer than ${max} characters`)
    return s.slice(0, max)
  }
  const file = (key: string, required: boolean) => {
    const v = raw[key]
    if (v == null && !required) return null
    if (typeof v !== 'string' || !GLB_NAME.test(v)) { problems.push(`"${key}" must be the name of a .glb file beside theme.json (letters, digits, - and _), for example "${key}.glb"`); return null }
    return v
  }
  const animations = (key: string): CrewAnimations => {
    const out: CrewAnimations = {}
    if (raw[key] == null) return out
    if (!isObject(raw[key])) { problems.push(`"${key}" must be an object: { "idle": ["Name of the animation"] }`); return out }
    for (const [state, v] of Object.entries(raw[key])) {
      const names = (Array.isArray(v) ? v : [v]).filter((n): n is string => typeof n === 'string' && !!n && n.length <= 100)
      if (!(CREW_STATES as readonly string[]).includes(state)) { warnings.push(`"${state.slice(0, 40)}" in "${key}" is not a status Crewdeck knows, so it is not used`); continue }
      if (names.length) out[state] = names.slice(0, 20)
    }
    return out
  }
  const view = (key: string) => {
    const v = isObject(raw[key]) ? raw[key] : {}
    const n = (k: string, def: number, min: number, max: number) => (typeof v[k] === 'number' && Number.isFinite(v[k]) ? Math.max(min, Math.min(max, v[k])) : def)
    return { zoom: n('zoom', 1, 0.3, 5), x: n('x', 0, -3, 3), y: n('y', 0, -3, 3), turn: n('turn', 0, -180, 180) }
  }
  const sounds: Record<string, string> = {}
  if (raw.sounds != null && !isObject(raw.sounds)) problems.push('"sounds" must be an object: { "your_turn": "done.mp3" }')
  else {
    for (const [state, v] of Object.entries(raw.sounds ?? {})) {
      if (!(CREW_SOUNDS as readonly string[]).includes(state)) warnings.push(`"${state.slice(0, 40)}" in "sounds" is not used: Crewdeck plays ${CREW_SOUNDS.join(', ')}`)
      else if (typeof v !== 'string' || !SOUND_NAME.test(v)) problems.push(`"${state}" in "sounds" must be the name of an .mp3, .ogg or .wav file beside theme.json`)
      else sounds[state] = v
    }
  }
  const manifest: CrewManifest = {
    format: 1, name: line('name', 40, true), author: line('author', 60, true), licence: line('licence', 40, true), description: line('description', 200, false),
    captain: file('captain', true) ?? '', helper: file('helper', false), style: raw.style === 'as made' ? 'as made' : 'cartoon',
    animations: animations('animations'), helperAnimations: animations('helperAnimations'),
    once: Array.isArray(raw.once) ? raw.once.filter((n: unknown): n is string => typeof n === 'string').slice(0, 100) : [],
    view: view('view'), helperView: view(isObject(raw.helperView) ? 'helperView' : 'view'), sounds
  }
  if (raw.style != null && raw.style !== 'as made' && raw.style !== 'cartoon') warnings.push('"style" is "cartoon" or "as made"; used "cartoon"')
  return { manifest, problems, warnings }
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
/** Extras of glTF that three.js draws without extra downloads. */
const EXTENSIONS = ['KHR_materials_unlit', 'KHR_mesh_quantization', 'KHR_texture_transform', 'KHR_materials_emissive_strength', 'KHR_materials_specular', 'KHR_materials_ior', 'KHR_materials_clearcoat', 'KHR_materials_sheen', 'KHR_lights_punctual']

/** Width and height of a PNG or JPEG, read from its header. */
function imageSize(b: Uint8Array): [number, number] | null {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length > 24 && d.getUint32(0) === 0x89504E47) return [d.getUint32(16), d.getUint32(20)]
  if (b.length > 4 && d.getUint16(0) === 0xFFD8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xFF) return null
      const m = b[i + 1]!
      if (m === 0xFF) { i++; continue }
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return [d.getUint16(i + 7), d.getUint16(i + 5)]
      i += 2 + d.getUint16(i + 2)
    }
  }
  return null
}

/** A .glb: whole, self-contained, and not so big (or lying about its size) that it would hang the page. */
export function checkGlb(name: string, b: Uint8Array): GlbInfo & { problems: string[] } {
  const problems: string[] = []
  const bad = (text: string) => ({ clips: [], triangles: 0, problems: [`${name}: ${text}`] })
  if (b.length > CREW_LIMITS.fileMb * 1048576) return bad(`larger than ${CREW_LIMITS.fileMb} MB`)
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length < 20 || d.getUint32(0, true) !== 0x46546C67) return bad('not a .glb file (binary glTF)')
  if (d.getUint32(4, true) !== 2) return bad('not glTF version 2')
  if (d.getUint32(8, true) !== b.length) return bad('the file is cut off or damaged')
  const jsonLength = d.getUint32(12, true)
  if (d.getUint32(16, true) !== 0x4E4F534A || 20 + jsonLength > b.length) return bad('the file is damaged')
  let g: any
  try { g = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jsonLength))) } catch { return bad('the file is damaged (its description is not JSON)') }
  if (!isObject(g)) return bad('the file is damaged')
  const binAt = 20 + jsonLength
  // One description, then at most one block of data, then the end: a reader takes the last description it finds.
  let bin = new Uint8Array()
  if (binAt !== b.length) {
    if (binAt + 8 > b.length || d.getUint32(binAt + 4, true) !== 0x004E4942 || binAt + 8 + d.getUint32(binAt, true) !== b.length) return bad('the file is damaged, or has more in it than one model')
    bin = b.subarray(binAt + 8)
  }
  const list = (k: string): any[] => (Array.isArray(g[k]) ? g[k] : [])
  const say = (text: string) => { if (problems.length < 12) problems.push(`${name}: ${text}`) }

  for (const e of new Set([...list('extensionsRequired'), ...list('extensionsUsed')])) {
    if (!EXTENSIONS.includes(e) && !/^KHR_materials_[a-z_]{1,40}$/.test(e)) say(/draco|meshopt/i.test(e) ? 'the model is compressed (Draco or meshopt): export it without compression' : /basisu|webp|avif/i.test(e) ? 'its pictures must be PNG or JPEG' : `needs the extension ${String(e).slice(0, 60)}, which Crewdeck does not have`)
  }
  if ([...list('buffers'), ...list('images')].some(x => x?.uri != null)) say('points at other files: export it as one .glb with everything inside')
  if (list('buffers').length > 1) say('has more than one buffer')
  const views = list('bufferViews')
  for (const v of views) if (!((v?.byteOffset ?? 0) >= 0 && v?.byteLength > 0 && (v.byteOffset ?? 0) + v.byteLength <= bin.length)) { say('the file is damaged (data outside the file)'); break }
  // An accessor may claim any size; the reader would make room for it. It must fit in the file.
  const fits = (a: any) => {
    const v = views[a?.bufferView]
    const item = (COMPONENTS[a?.type] ?? 0) * (BYTES[a?.componentType] ?? 0)
    if (!v || !item || !Number.isInteger(a.count) || a.count < 1 || a.sparse) return false
    return (a.byteOffset ?? 0) + (a.count - 1) * Math.max(item, v.byteStride ?? 0) + item <= v.byteLength
  }
  const accessors = list('accessors')
  if (!accessors.every(fits)) say('the file is damaged, or uses "sparse" data, which is not supported')
  for (const key of ['nodes', 'clips', 'images'] as const) {
    const n = list(key === 'clips' ? 'animations' : key).length
    if (n > CREW_LIMITS[key]) say(`${n} ${key === 'clips' ? 'animations' : key === 'nodes' ? 'objects' : 'pictures'}; the most is ${CREW_LIMITS[key]}`)
  }
  for (const s of list('skins')) if (!Array.isArray(s?.joints) || s.joints.length > CREW_LIMITS.joints) { say(`a skeleton with more than ${CREW_LIMITS.joints} bones`); break }
  // three.js writes the name into the program for the graphics card.
  if (list('materials').some(m => /[\p{Cc}\u2028\u2029\\]/u.test(String(m?.name ?? '')))) say('the name of a material has a line break or a backslash in it')
  for (const i of list('images')) {
    const v = views[i?.bufferView]
    const size = v ? imageSize(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)) : null
    if (!size) say('its pictures must be PNG or JPEG')
    else if (Math.max(...size) > CREW_LIMITS.imageSize) say(`a picture of ${size[0]} × ${size[1]}; the most is ${CREW_LIMITS.imageSize} × ${CREW_LIMITS.imageSize}`)
  }
  const meshTriangles = list('meshes').map((m: any) => (Array.isArray(m?.primitives) ? m.primitives : []).reduce((n: number, p: any) => n + (accessors[p?.indices ?? p?.attributes?.POSITION]?.count ?? 0) / 3, 0))
  const primitives = list('meshes').map((m: any): any[] => (Array.isArray(m?.primitives) ? m.primitives : []))
  const parts = list('nodes').reduce((n: number, o: any) => n + (o?.mesh != null ? primitives[o.mesh]?.length ?? 0 : 0), 0)
  if (parts > CREW_LIMITS.parts) say(`${parts} separate parts to draw; the most is ${CREW_LIMITS.parts}: join them`)
  const morph = primitives.flat().reduce((n: number, p: any) => n + (Array.isArray(p?.targets) ? p.targets.length : 0) * (accessors[p?.attributes?.POSITION]?.count ?? 0), 0)
  if (morph > CREW_LIMITS.morph) say('its shape keys (morph targets) are too large')
  if (list('animations').reduce((n: number, a: any) => n + (Array.isArray(a?.channels) ? a.channels.length : 0), 0) > CREW_LIMITS.channels) say('its animations move too many things')
  const triangles = Math.round(list('nodes').reduce((n: number, o: any) => n + (o?.mesh != null ? meshTriangles[o.mesh] ?? 0 : 0), 0))
  if (triangles > CREW_LIMITS.triangles) say(`${triangles} triangles; the most is ${CREW_LIMITS.triangles}, because many characters are on screen at once`)
  if (!triangles && !problems.length) say('has no 3D shape in it')
  return { clips: list('animations').map((a: any, i: number) => (typeof a?.name === 'string' && a.name ? a.name : `animation_${i}`)), triangles, problems }
}

/** A short sound of the kind its name says. */
export function checkSound(name: string, b: Uint8Array): string[] {
  if (b.length > CREW_LIMITS.soundKb * 1024) return [`${name}: larger than ${CREW_LIMITS.soundKb} KB`]
  const text = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
  const kind = text(0, 4) === 'OggS' ? 'ogg' : text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE' ? 'wav' : text(0, 3) === 'ID3' || (b[0] === 0xFF && (b[1]! & 0xE0) === 0xE0) ? 'mp3' : null
  return kind === name.split('.').pop() ? [] : [`${name}: not a sound file of that kind`]
}

/** The whole theme: `read` gives a file of it, or null when it is not there. */
export async function checkCrewTheme(read: (name: string) => Promise<Uint8Array | null>): Promise<CrewCheck & { files: Record<string, Uint8Array> }> {
  const files: Record<string, Uint8Array> = {}
  const json = await read('theme.json')
  if (!json) return { manifest: null, problems: ['There is no theme.json, so this is not a Crew theme'], warnings: [], files }
  if (json.length > CREW_LIMITS.jsonKb * 1024) return { manifest: null, problems: [`theme.json is larger than ${CREW_LIMITS.jsonKb} KB`], warnings: [], files }
  files['theme.json'] = json
  const { manifest, problems, warnings } = checkManifest(new TextDecoder().decode(json))
  if (!manifest || problems.length) return { manifest: null, problems, warnings, files }
  const animate = (file: string, clips: string[], wanted: CrewAnimations, key: string) => {
    for (const n of new Set(Object.values(wanted).flat())) if (!clips.includes(n)) problems.push(`"${key}" names the animation "${n}", which is not in ${file}${clips.length ? ` (it has: ${clips.slice(0, 20).join(', ')})` : ' (it has none)'}`)
    if (!wanted.idle) warnings.push(clips.length ? `No "idle" in "${key}": a status without an animation only sways` : `${file} has no animations: Crewdeck moves the whole character`)
  }
  for (const [key, file] of [['animations', manifest.captain], ['helperAnimations', manifest.helper]] as const) {
    if (!file) continue
    const bytes = file === manifest.captain && files[file] ? files[file]! : await read(file)
    if (!bytes) { problems.push(`${file} is named in theme.json, but the file is not there`); continue }
    files[file] = bytes
    const info = checkGlb(file, bytes)
    problems.push(...info.problems)
    if (!info.problems.length) animate(file, info.clips, manifest[key], key)
  }
  for (const file of new Set(Object.values(manifest.sounds))) {
    const bytes = await read(file)
    if (!bytes) { problems.push(`${file} is named in theme.json, but the file is not there`); continue }
    files[file] = bytes
    problems.push(...checkSound(file, bytes))
  }
  return { manifest: problems.length ? null : manifest, problems, warnings, files }
}
