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

export const CREW_LIMITS = { fileMb: 10, triangles: 60_000, nodes: 500, clips: 100, joints: 200, images: 8, imageSize: 2048, parts: 500, morph: 1_000_000, channels: 20_000, jsonKb: 64, soundKb: 300,
  modelJsonMb: 6, vertices: 200_000, materials: 300, textures: 32, skins: 20, depth: 100, values: 10_000_000 }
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
/** `clean`: the same model with only the things Crewdeck knows, each of them checked. Only this goes to the 3D reader; null = refused. */
export interface GlbInfo { clips: string[], triangles: number, clean: Uint8Array | null }
export interface CrewCheck { manifest: CrewManifest | null, problems: string[], warnings: string[] }

/** A theme as the dashboard sees it. */
export interface CrewTheme extends CrewManifest {
  id: string
  /** Changes with every install, so the browser never shows an old file. */
  version: string
  repo: string | null
  folder: string | null
  commit: string | null
  /** Tells two versions apart, 7 characters: of the GitHub commit, or of the files themselves for a folder. '' = a folder read before this was kept. */
  hash: string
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
  /** `installed`: exactly this version. An older one may be there too. */
  list: (CrewListEntry & { id: string, installed: boolean })[]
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
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')) } catch (e: any) { return { manifest: null, problems: [`theme.json is not valid JSON: ${shown(e.message, 200)}`], warnings } }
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
      if (!(CREW_STATES as readonly string[]).includes(state)) { warnings.push(`"${shown(state, 40)}" in "${key}" is not a status Crewdeck knows, so it is not used`); continue }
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
      if (!(CREW_SOUNDS as readonly string[]).includes(state)) warnings.push(`"${shown(state, 40)}" in "sounds" is not used: Crewdeck plays ${CREW_SOUNDS.join(', ')}`)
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

/** For a sentence on the screen, in a terminal or in GitHub's log: no line breaks, control or direction characters. */
const shown = (v: unknown, max = 60) => String(v).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').slice(0, max)

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
/** Extras of glTF that three.js draws without extra downloads. */
const EXTENSIONS = ['KHR_mesh_quantization', 'KHR_texture_transform', 'KHR_lights_punctual', 'KHR_materials_unlit', 'KHR_materials_emissive_strength', 'KHR_materials_specular', 'KHR_materials_ior', 'KHR_materials_clearcoat', 'KHR_materials_sheen',
  'KHR_materials_transmission', 'KHR_materials_volume', 'KHR_materials_iridescence', 'KHR_materials_anisotropy', 'KHR_materials_dispersion']

type Accessor = { bufferView: number, byteOffset: number, componentType: number, count: number, type: string, normalized?: true, min?: number[], max?: number[] }
type Primitive = { attributes: Record<string, number>, indices?: number, material?: number, mode: 4, targets?: Record<string, number>[] }

/**
 * Reads the description of a model into a new one: only fields named here, only of the kind they should be, every number that points
 * at something pointing at something that is there. What is not named here is left out, so a trick in a field Crewdeck does not know
 * (an undeclared extension, for example) never reaches the 3D reader. `say` = refused.
 */
function cleanModel(g: Record<string, any>, bin: Uint8Array, say: (text: string) => void) {
  const list = (v: unknown): any[] => (Array.isArray(v) ? v : [])
  const rows = (k: string, most: number, what: string) => {
    const all = list(g[k])
    if (all.length > most) say(`${all.length} ${what}; the most is ${most}`)
    return all.slice(0, most).map((v): Record<string, any> => (isObject(v) ? v : {}))
  }
  let broken = ''
  const damaged = (what: string) => { broken ||= what }
  const count = (k: string) => list(g[k]).length
  const whole = (v: unknown, max: number, what: string, def?: number): number => {
    if (v === undefined && def !== undefined) return def
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max) return v
    damaged(what)
    return def ?? 0
  }
  const to = (v: unknown, k: string) => whole(v, count(k) - 1, `it points at something in "${k}" that is not there`)
  const maybe = (v: unknown, k: string) => (v === undefined ? undefined : to(v, k))
  const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e9 ? v : undefined)
  const numbers = (v: unknown, n: number) => {
    if (v === undefined) return undefined
    if (Array.isArray(v) && v.length === n && v.every(x => number(x) !== undefined)) return v as number[]
    damaged('a value is not a number')
    return undefined
  }
  const name = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 200) : undefined)
  const oneOf = <T>(v: unknown, of: T[]) => (of.includes(v as T) ? v as T : undefined)

  // ---- the data: every block inside the file, every list inside its block ----
  const views = rows('bufferViews', CREW_LIMITS.values, 'blocks of data').map((v) => {
    const byteOffset = whole(v.byteOffset, bin.length, 'data outside the file', 0)
    const byteLength = whole(v.byteLength, bin.length - byteOffset, 'data outside the file')
    if (!byteLength || (v.buffer ?? 0) !== 0) damaged('data outside the file')
    const byteStride = v.byteStride === undefined ? undefined : whole(v.byteStride, 252, 'data outside the file')
    return { buffer: 0, byteOffset, byteLength, ...(byteStride ? { byteStride } : {}), target: oneOf(v.target, [34962, 34963]) }
  })
  let values = 0
  const accessors = rows('accessors', CREW_LIMITS.values, 'lists of data').map((a): Accessor => {
    const v = views[to(a.bufferView, 'bufferViews')]
    const size = COMPONENTS[oneOf(a.type, Object.keys(COMPONENTS)) ?? ''] ?? 0
    const bytes = BYTES[oneOf(a.componentType, Object.keys(BYTES).map(Number)) ?? 0] ?? 0
    const byteOffset = whole(a.byteOffset, bin.length, 'data outside the file', 0)
    const n = whole(a.count, bin.length, 'data outside the file')
    // A list may claim any size; the reader would make room for it. It must fit in the file.
    if (!v || !size || !bytes || !n || a.sparse || byteOffset + (n - 1) * Math.max(size * bytes, v.byteStride ?? 0) + size * bytes > v.byteLength || (v.byteOffset + byteOffset) % bytes || (v.byteStride ?? 0) % bytes) damaged('data outside the file, or "sparse" data, which is not supported')
    values += n * size
    return { bufferView: a.bufferView, byteOffset, componentType: a.componentType, count: n, type: a.type, ...(a.normalized === true ? { normalized: true } : {}), ...(a.min ? { min: numbers(a.min, size) } : {}), ...(a.max ? { max: numbers(a.max, size) } : {}) }
  })
  // The same few bytes can be named again and again, and each time they go to the graphics card.
  if (values > CREW_LIMITS.values) say(`too much data (${values} values; the most is ${CREW_LIMITS.values})`)
  if (broken) { say(`the file is damaged (${broken})`); return null }
  const d = new DataView(bin.buffer, bin.byteOffset, bin.byteLength)
  /** Every value of a list; false = one of them is not good. */
  const every = (a: Accessor, good: (v: number) => boolean) => {
    const v = views[a.bufferView]!
    const [size, bytes, c] = [COMPONENTS[a.type]!, BYTES[a.componentType]!, a.componentType]
    const step = v.byteStride ?? size * bytes
    for (let i = 0, at = v.byteOffset + a.byteOffset; i < a.count; i++, at += step) {
      for (let k = 0, p = at; k < size; k++, p += bytes) if (!good(c === 5126 ? d.getFloat32(p, true) : c === 5125 ? d.getUint32(p, true) : c === 5123 ? d.getUint16(p, true) : c === 5122 ? d.getInt16(p, true) : c === 5121 ? d.getUint8(p) : d.getInt8(p))) return false
    }
    return true
  }
  accessors.forEach((a) => { if (a.componentType === 5126 && !every(a, v => Math.abs(v) <= 1e9)) damaged('a value is not a number') })

  // ---- how it looks ----
  const texture = (v: unknown) => {
    if (!isObject(v)) return undefined
    const t = v.extensions?.KHR_texture_transform
    return { index: to(v.index, 'textures'), texCoord: whole(v.texCoord, 3, 'a picture is laid on wrongly', 0), scale: number(v.scale), strength: number(v.strength), ...(isObject(t) ? { extensions: { KHR_texture_transform: { offset: numbers(t.offset, 2), rotation: number(t.rotation), scale: numbers(t.scale, 2) } } } : {}) }
  }
  const materials = rows('materials', CREW_LIMITS.materials, 'materials').map((m) => {
    // three.js writes the name into the program for the graphics card.
    if (typeof m.name === 'string' && /[\p{Cc}\u2028\u2029\\]/u.test(m.name)) say('the name of a material has a line break or a backslash in it')
    const p = isObject(m.pbrMetallicRoughness) ? m.pbrMetallicRoughness : {}
    const extensions = Object.fromEntries(EXTENSIONS.filter(e => e.startsWith('KHR_materials_') && isObject(m.extensions) && Object.hasOwn(m.extensions, e) && isObject(m.extensions[e])).map(e => [e,
      Object.fromEntries(Object.entries(m.extensions[e]).flatMap(([k, v]) => (!/^[a-zA-Z]{1,40}$/.test(k) ? [] : typeof v === 'number' ? [[k, number(v)]] : Array.isArray(v) ? [[k, numbers(v, 3)]] : /Texture$/.test(k) ? [[k, texture(v)]] : [])))]))
    return {
      name: name(m.name), doubleSided: m.doubleSided === true, alphaMode: oneOf(m.alphaMode, ['OPAQUE', 'MASK', 'BLEND']), alphaCutoff: number(m.alphaCutoff), emissiveFactor: numbers(m.emissiveFactor, 3),
      pbrMetallicRoughness: { baseColorFactor: numbers(p.baseColorFactor, 4), metallicFactor: number(p.metallicFactor), roughnessFactor: number(p.roughnessFactor), baseColorTexture: texture(p.baseColorTexture), metallicRoughnessTexture: texture(p.metallicRoughnessTexture) },
      normalTexture: texture(m.normalTexture), occlusionTexture: texture(m.occlusionTexture), emissiveTexture: texture(m.emissiveTexture), extensions
    }
  })
  const images = rows('images', CREW_LIMITS.images, 'pictures').map((i) => {
    if (i.uri != null) return {}
    const v = views[to(i.bufferView, 'bufferViews')]
    const data = v ? bin.subarray(v.byteOffset, v.byteOffset + v.byteLength) : new Uint8Array()
    const size = imageSize(data)
    if (!size) say('its pictures must be PNG or JPEG')
    else if (Math.max(...size) > CREW_LIMITS.imageSize || !Math.min(...size)) say(`a picture of ${size[0]} × ${size[1]}; the most is ${CREW_LIMITS.imageSize} × ${CREW_LIMITS.imageSize}`)
    return { bufferView: i.bufferView, mimeType: data[0] === 0xFF ? 'image/jpeg' : 'image/png' } // what it is, not what it says
  })
  const samplers = rows('samplers', CREW_LIMITS.textures, 'ways to lay on a picture').map(t => ({ magFilter: oneOf(t.magFilter, [9728, 9729]), minFilter: oneOf(t.minFilter, [9728, 9729, 9984, 9985, 9986, 9987]), wrapS: oneOf(t.wrapS, [33071, 33648, 10497]), wrapT: oneOf(t.wrapT, [33071, 33648, 10497]) }))
  const textures = rows('textures', CREW_LIMITS.textures, 'textures').map(t => ({ source: to(t.source, 'images'), sampler: maybe(t.sampler, 'samplers') }))

  // ---- shapes ----
  const shapes = ['POSITION', 'NORMAL', 'TANGENT', 'TEXCOORD_0', 'TEXCOORD_1', 'TEXCOORD_2', 'TEXCOORD_3', 'COLOR_0', 'JOINTS_0', 'WEIGHTS_0']
  const kind: Record<string, string[]> = { POSITION: ['VEC3'], NORMAL: ['VEC3'], TANGENT: ['VEC4', 'VEC3'], COLOR_0: ['VEC3', 'VEC4'], JOINTS_0: ['VEC4'], WEIGHTS_0: ['VEC4'] }
  const pointsAt = new Map<string, boolean>() // the same list with the same limit is looked through once
  const below = (at: number, limit: number) => {
    const key = `${at} ${limit}`
    if (!pointsAt.has(key)) pointsAt.set(key, !!accessors[at] && every(accessors[at], v => v >= 0 && v < limit))
    return pointsAt.get(key)!
  }
  const attributes = (v: unknown, of: string[], points: number) => Object.fromEntries(of.filter(k => isObject(v) && v[k] !== undefined).map((k) => {
    const at = to((v as any)[k], 'accessors')
    if (accessors[at] && (!(kind[k] ?? ['VEC2']).includes(accessors[at].type) || accessors[at].count !== points)) damaged('a shape does not fit together')
    return [k, at]
  }))
  const meshes = rows('meshes', CREW_LIMITS.parts, 'shapes').map(m => ({
    name: name(m.name), weights: Array.isArray(m.weights) ? numbers(m.weights, m.weights.length) : undefined,
    primitives: list(m.primitives).slice(0, CREW_LIMITS.parts + 1).map((v): Primitive => {
      const p = isObject(v) ? v : {}
      if ((p.mode ?? 4) !== 4) say('has points, lines or strips in it: only triangles are drawn')
      const points = accessors[to(p.attributes?.POSITION, 'accessors')]?.count ?? 0
      if (!points) damaged('a shape without points')
      const indices = maybe(p.indices, 'accessors')
      const index = indices === undefined ? null : accessors[indices]
      if (index && (index.type !== 'SCALAR' || ![5121, 5123, 5125].includes(index.componentType) || !below(indices!, points))) damaged('a shape uses points it does not have')
      return { attributes: attributes(p.attributes, shapes, points), indices, material: maybe(p.material, 'materials'), mode: 4, targets: Array.isArray(p.targets) && p.targets.length ? (p.targets.length > 1000 && say('its shape keys (morph targets) are too large'), p.targets.slice(0, 1000)).map((t: unknown) => attributes(t, ['POSITION', 'NORMAL', 'TANGENT'], points)) : undefined }
    })
  }))
  const skins = rows('skins', CREW_LIMITS.skins, 'skeletons').map((k) => {
    const joints = list(k.joints)
    if (!joints.length || joints.length > CREW_LIMITS.joints) say(`a skeleton with ${joints.length} bones; the most is ${CREW_LIMITS.joints}`)
    const inverseBindMatrices = maybe(k.inverseBindMatrices, 'accessors')
    const matrices = inverseBindMatrices === undefined ? null : accessors[inverseBindMatrices]
    if (matrices && (matrices.type !== 'MAT4' || matrices.componentType !== 5126 || matrices.count < joints.length)) damaged('a skeleton does not fit together')
    return { name: name(k.name), joints: joints.slice(0, CREW_LIMITS.joints).map(n => to(n, 'nodes')), inverseBindMatrices, skeleton: maybe(k.skeleton, 'nodes') }
  })

  // ---- the character: a tree, every thing in it once ----
  const nodes = rows('nodes', CREW_LIMITS.nodes, 'objects').map((n) => {
    const node = {
      name: name(n.name), children: Array.isArray(n.children) && n.children.length ? n.children.slice(0, CREW_LIMITS.nodes).map((c: unknown) => to(c, 'nodes')) : undefined, mesh: maybe(n.mesh, 'meshes'), skin: maybe(n.skin, 'skins'),
      matrix: numbers(n.matrix, 16), translation: numbers(n.translation, 3), rotation: numbers(n.rotation, 4), scale: numbers(n.scale, 3), weights: Array.isArray(n.weights) ? numbers(n.weights, n.weights.length) : undefined
    }
    // A point can only follow a bone that is there.
    for (const p of meshes[node.mesh ?? -1]?.primitives ?? []) if (node.skin !== undefined && !(p.attributes.JOINTS_0 !== undefined && p.attributes.WEIGHTS_0 !== undefined && accessors[p.attributes.JOINTS_0]?.componentType !== 5126 && below(p.attributes.JOINTS_0, skins[node.skin]?.joints.length ?? 0))) damaged('a shape follows bones it does not have')
    return node
  })
  const scenes = list(g.scenes)
  const scene = scenes[whole(g.scene, 1000, 'no scene', 0)]
  const first = isObject(scene) ? list(scene.nodes).slice(0, CREW_LIMITS.nodes + 1).map(n => to(n, 'nodes')) : []
  const seen = new Set<number>()
  for (let row = first, depth = 0; row.length; depth++) {
    if (depth > CREW_LIMITS.depth) { say(`objects inside objects, more than ${CREW_LIMITS.depth} deep`); break }
    if (row.some(n => seen.has(n) || !seen.add(n))) { damaged('an object is inside itself, or in two places'); break }
    row = row.flatMap(n => nodes[n]?.children ?? [])
  }
  if (skins.some(k => k.joints.some(n => !seen.has(n)))) damaged('a bone is not part of the character')
  // What is not in the picture is not looked at any further, so it stays out.
  nodes.forEach((n, i) => { if (!seen.has(i)) nodes[i] = {} as typeof n })

  // ---- movement ----
  const animations = rows('animations', CREW_LIMITS.clips, 'animations').map((a, i) => {
    const samplers = list(a.samplers).slice(0, CREW_LIMITS.channels).map((v) => {
      const s = isObject(v) ? v : {}
      const [input, output] = [to(s.input, 'accessors'), to(s.output, 'accessors')]
      if (accessors[input]?.type !== 'SCALAR' || accessors[input]?.componentType !== 5126) damaged('an animation without times')
      return { input, output, interpolation: oneOf(s.interpolation, ['LINEAR', 'STEP', 'CUBICSPLINE']) }
    })
    const channels = list(a.channels).slice(0, CREW_LIMITS.channels + 1).flatMap((v) => {
      const target = isObject(v) && isObject(v.target) ? v.target : {}
      const path = oneOf(target.path, ['translation', 'rotation', 'scale', 'weights'])
      if (!path || target.node === undefined) return [] // moves something Crewdeck does not know
      const node = to(target.node, 'nodes')
      const sampler = whole((v as any).sampler, samplers.length - 1, 'an animation without data')
      const s = samplers[sampler]
      const [keys, data] = [accessors[s?.input ?? -1], accessors[s?.output ?? -1]]
      const each = s?.interpolation === 'CUBICSPLINE' ? 3 : 1
      if (keys && data && (path === 'weights' ? data.type !== 'SCALAR' || data.count % (keys.count * each) : data.type !== (path === 'rotation' ? 'VEC4' : 'VEC3') || data.count !== keys.count * each)) damaged('an animation does not fit together')
      return [{ sampler, target: { node, path } }]
    })
    return { name: name(a.name) ?? `animation_${i}`, channels, samplers }
  })
  if (broken) { say(`the file is damaged (${broken})`); return null }

  const parts = nodes.reduce((n, o) => n + (meshes[o.mesh ?? -1]?.primitives.length ?? 0), 0)
  if (parts > CREW_LIMITS.parts) say(`${parts} separate parts to draw; the most is ${CREW_LIMITS.parts}: join them`)
  const drawn = nodes.flatMap(o => meshes[o.mesh ?? -1]?.primitives ?? [])
  const points = (p: Primitive) => accessors[p.attributes.POSITION!]!.count
  if (drawn.reduce((n, p) => n + (p.targets?.length ?? 0) * points(p), 0) > CREW_LIMITS.morph) say('its shape keys (morph targets) are too large')
  if (animations.reduce((n, a) => n + a.channels.length, 0) > CREW_LIMITS.channels) say('its animations move too many things')
  const vertices = drawn.reduce((n, p) => n + points(p), 0)
  if (vertices > CREW_LIMITS.vertices) say(`${vertices} points; the most is ${CREW_LIMITS.vertices}, because many characters are on screen at once`)
  const triangles = Math.round(drawn.reduce((n, p) => n + (p.indices === undefined ? points(p) : accessors[p.indices]!.count) / 3, 0))
  if (triangles > CREW_LIMITS.triangles) say(`${triangles} triangles; the most is ${CREW_LIMITS.triangles}, because many characters are on screen at once`)
  if (!triangles) say('has no 3D shape in it')

  const some = (o: Record<string, any[]>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v.length)) // an empty list is not allowed in glTF
  const extensionsUsed = EXTENSIONS.filter(e => e !== 'KHR_lights_punctual' && list(g.extensionsUsed).includes(e))
  return { triangles, clips: animations.map(a => a.name), json: { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: first }], ...some({ nodes, meshes, materials, textures, samplers, images, skins, animations, accessors, bufferViews: views, extensionsUsed }), buffers: [{ byteLength: bin.length }] } }
}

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
  const refused = () => ({ clips: [], triangles: 0, clean: null, problems })
  const say = (text: string) => { const line = `${name}: ${text}`; if (problems.length < 12 && !problems.includes(line)) problems.push(line) }
  const bad = (text: string) => { say(text); return refused() }
  if (b.length > CREW_LIMITS.fileMb * 1048576) return bad(`larger than ${CREW_LIMITS.fileMb} MB`)
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length < 20 || d.getUint32(0, true) !== 0x46546C67) return bad('not a .glb file (binary glTF)')
  if (d.getUint32(4, true) !== 2) return bad('not glTF version 2')
  if (d.getUint32(8, true) !== b.length) return bad('the file is cut off or damaged')
  const jsonLength = d.getUint32(12, true)
  if (d.getUint32(16, true) !== 0x4E4F534A || 20 + jsonLength > b.length) return bad('the file is damaged')
  if (jsonLength > CREW_LIMITS.modelJsonMb * 1048576) return bad(`its description is larger than ${CREW_LIMITS.modelJsonMb} MB`)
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
  for (const e of new Set([...list('extensionsRequired'), ...list('extensionsUsed')])) {
    if (!EXTENSIONS.includes(e) && !/^KHR_materials_[a-z_]{1,40}$/.test(e)) say(/draco|meshopt/i.test(e) ? 'the model is compressed (Draco or meshopt): export it without compression' : /basisu|webp|avif/i.test(e) ? 'its pictures must be PNG or JPEG' : `needs the extension ${shown(e)}, which Crewdeck does not have`)
  }
  if ([...list('buffers'), ...list('images')].some(x => x?.uri != null)) say('points at other files: export it as one .glb with everything inside')
  if (list('buffers').length > 1) say('has more than one buffer')
  if (problems.length) return refused()
  let model: ReturnType<typeof cleanModel> = null
  try { model = cleanModel(g, bin, say) } catch { return bad('the file is damaged') } // broken in a way nobody thought of
  if (!model || problems.length) return refused()
  return { clips: model.clips, triangles: model.triangles, clean: pack(model.json, bin), problems }
}

/** A .glb of a description and its data. */
function pack(json: object, bin: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const [jsonLength, binLength] = [Math.ceil(text.length / 4) * 4, Math.ceil(bin.length / 4) * 4]
  const out = new Uint8Array(20 + jsonLength + (bin.length ? 8 + binLength : 0))
  const d = new DataView(out.buffer)
  ;[0x46546C67, 2, out.length, jsonLength, 0x4E4F534A].forEach((v, i) => d.setUint32(i * 4, v, true))
  out.fill(0x20, 20, 20 + jsonLength)
  out.set(text, 20)
  if (bin.length) {
    d.setUint32(20 + jsonLength, binLength, true)
    d.setUint32(24 + jsonLength, 0x004E4942, true)
    out.set(bin, 28 + jsonLength)
  }
  return out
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
    for (const n of new Set(Object.values(wanted).flat())) if (!clips.includes(n)) problems.push(`"${key}" names the animation "${shown(n, 100)}", which is not in ${file}${clips.length ? ` (it has: ${clips.slice(0, 20).map(c => shown(c)).join(', ')})` : ' (it has none)'}`)
    if (!wanted.idle) warnings.push(clips.length ? `No "idle" in "${key}": a status without an animation only sways` : `${file} has no animations: Crewdeck moves the whole character`)
  }
  for (const [key, file] of [['animations', manifest.captain], ['helperAnimations', manifest.helper]] as const) {
    if (!file) continue
    const bytes = file === manifest.captain && files[file] ? files[file]! : await read(file)
    if (!bytes) { problems.push(`${file} is named in theme.json, but the file is not there`); continue }
    const info = checkGlb(file, bytes)
    files[file] = info.clean ?? bytes // kept is what was checked, not what came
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
