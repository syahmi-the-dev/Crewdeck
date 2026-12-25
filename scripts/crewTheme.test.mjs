// What may be installed as a Crew theme (shared/crewTheme.ts): good files pass; broken, lying and hostile ones say why not.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { checkCrewTheme, checkGlb, checkManifest, CREW_FALLBACK, CREW_STATES, crewDraw, crewRepo } from '../shared/crewTheme.ts'

/** A .glb with one triangle; `change` edits its description before it is packed. */
function glb(change = () => {}, bin = Buffer.alloc(36 + 8)) {
  const g = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteLength: 36 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [0, 0, 0] }],
    animations: [{ name: 'Sit', channels: [], samplers: [] }, { name: 'Fall', channels: [], samplers: [] }]
  }
  change(g)
  let json = Buffer.from(JSON.stringify(g)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)])
  const head = Buffer.alloc(20); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + bin.length, 8); head.writeUInt32LE(json.length, 12); head.writeUInt32LE(0x4E4F534A, 16)
  const mid = Buffer.alloc(8); mid.writeUInt32LE(bin.length, 0); mid.writeUInt32LE(0x004E4942, 4)
  return new Uint8Array(Buffer.concat([head, json, mid, bin]))
}
const manifest = (more = {}) => ({ format: 1, name: 'Fox', author: 'someone', licence: 'CC0-1.0', captain: 'captain.glb', animations: { idle: ['Sit'], failed: 'Fall' }, once: ['Fall'], ...more })
const check = (json, files = { 'captain.glb': glb() }) => checkCrewTheme(async n => (n === 'theme.json' ? json && new TextEncoder().encode(typeof json === 'string' ? json : JSON.stringify(json)) : files[n]) || null)
const refused = async (why, json, files) => { const r = await check(json, files); assert.equal(r.manifest, null, `accepted: ${why}`); assert(r.problems.some(p => why.test(p)), `${why} not in ${JSON.stringify(r.problems)}`) }

const good = await check(manifest())
assert.deepEqual(good.problems, []); assert.deepEqual(good.warnings, []); assert.equal(good.manifest.name, 'Fox'); assert.deepEqual(good.manifest.animations.failed, ['Fall'])
assert.deepEqual(Object.keys(good.files), ['theme.json', 'captain.glb'])
// No animation at all is allowed: Crewdeck moves the character.
const still = await check(manifest({ animations: undefined }), { 'captain.glb': glb((g) => { delete g.animations }) })
assert(still.manifest && still.warnings.length === 1)

await refused(/no theme\.json/, null)
await refused(/not valid JSON/, '{ "format": 1,')
await refused(/newer Crewdeck/, manifest({ format: 2 }))
await refused(/needs "name"/, manifest({ name: ' ' }))
await refused(/must be the name of a \.glb/, manifest({ captain: '../../secret.glb' }))
await refused(/must be the name of a \.glb/, manifest({ helper: 'https://evil.example/x.glb' }))
await refused(/not there/, manifest({ captain: 'cat.glb' }))
await refused(/"Jump", which is not in captain\.glb \(it has: Sit, Fall\)/, manifest({ animations: { idle: ['Jump'] } })) // an update that renamed an animation
assert((await check(manifest({ animations: { idle: ['Sit'], dancing: ['Sit'] } }))).warnings[0].includes('dancing'))
assert.equal(checkManifest(JSON.stringify(manifest({ name: 'F\u202Eo\nx' }))).manifest.name, 'F o x')
assert.equal(checkManifest(JSON.stringify(manifest({ view: { zoom: 1e9, y: 'up' } }))).manifest.view.zoom, 5)

// Sounds: short, really a sound, only for the moments Crewdeck plays.
const ogg = new TextEncoder().encode('OggS and the rest')
const loud = await check(manifest({ sounds: { failed: 'oh-no.ogg', idle: 'hum.ogg' } }), { 'captain.glb': glb(), 'oh-no.ogg': ogg })
assert.deepEqual(loud.manifest.sounds, { failed: 'oh-no.ogg' }); assert(loud.files['oh-no.ogg']); assert(loud.warnings[0].includes('idle')); assert.deepEqual(good.manifest.sounds, {}); assert.deepEqual(checkManifest(JSON.stringify(loud.manifest)).manifest, loud.manifest)
await refused(/not a sound file/, manifest({ sounds: { failed: 'x.mp3' } }), { 'captain.glb': glb(), 'x.mp3': ogg })
await refused(/larger than 300 KB/, manifest({ sounds: { failed: 'x.ogg' } }), { 'captain.glb': glb(), 'x.ogg': Buffer.concat([ogg, Buffer.alloc(400_000)]) })
await refused(/must be the name of an/, manifest({ sounds: { failed: '../x.ogg' } }))
await refused(/not there/, manifest({ sounds: { failed: 'gone.wav' } }))

const bad = (why, bytes) => { const r = checkGlb('x.glb', bytes); assert(r.problems.some(p => why.test(p)), `${why} not in ${JSON.stringify(r.problems)}`) }
assert.equal(checkGlb('x.glb', glb()).triangles, 1)
bad(/not a \.glb/, new TextEncoder().encode('<!doctype html><title>404: Not Found</title>'))
bad(/cut off/, glb().subarray(0, 200))
bad(/other files/, glb((g) => { g.images = [{ uri: 'https://evil.example/pixel.png' }] }))
bad(/other files/, glb((g) => { g.buffers[0].uri = 'file:///C:/secret.bin' }))
// What a reader would do more with than the check has seen.
const extra = (type, text) => { const b = glb(); const j = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4)); const h = Buffer.alloc(8); h.writeUInt32LE(j.length, 0); h.writeUInt32LE(type, 4); const all = Buffer.concat([b, h, j]); all.writeUInt32LE(all.length, 8); return all }
bad(/more in it than one model/, extra(0x4E4F534A, '{"asset":{"version":"2.0"}}'))
bad(/more in it than one model/, extra(0x004E4942, 'data'))
bad(/EXT_mesh_gpu_instancing/, glb((g) => { g.extensionsUsed = ['EXT_mesh_gpu_instancing'] }))
bad(/line break or a backslash/, glb((g) => { g.materials = [{ name: 'x\nvoid main(){for(;;);}' }] }))
bad(/line break or a backslash/, glb((g) => { g.materials = [{ name: 'x\\' }] }))
bad(/shape keys/, glb((g) => { g.meshes[0].primitives[0].targets = Array(1001).fill({ POSITION: 0 }) }))
bad(/separate parts/, glb((g) => { g.meshes[0].primitives = Array(501).fill(g.meshes[0].primitives[0]) }))
assert.deepEqual(checkGlb('x.glb', glb((g) => { g.extensionsUsed = ['KHR_materials_transmission']; g.materials = [{ name: 'Bloß Haut.001' }] })).problems, [])
bad(/compressed/, glb((g) => { g.extensionsRequired = ['KHR_draco_mesh_compression'] }))
bad(/damaged/, glb((g) => { g.accessors[0].count = 2_000_000_000 })) // would make the page ask for 24 GB
bad(/damaged/, glb((g) => { delete g.accessors[0].bufferView; g.accessors[0].count = 1e9 }))
bad(/outside the file/, glb((g) => { g.bufferViews[0].byteLength = 1e9 }))
bad(/no 3D shape/, glb((g) => { g.nodes = [{}] }))
bad(/objects; the most/, glb((g) => { g.nodes = Array.from({ length: 501 }, () => ({})) }))
// What reached the 3D reader before 2026-12-25 without a word (each could freeze the page).
const child = (b) => JSON.parse(Buffer.from(b.subarray(20, 20 + new DataView(b.buffer, b.byteOffset).getUint32(12, true))).toString())
const kept = glb((g) => { // an extension that is used but not declared, and fields nobody asked for: cut out
  g.nodes[0].extensions = { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 0 } } }; g.nodes[0].extras = { a: 1 }; g.extensions = { KHR_lights_punctual: { lights: [] } }; g.materials = [{ name: 'A', __proto__: null, onBeforeCompile: 'x', extensions: { EVIL_x: {}, KHR_materials_ior: { ior: 1.4, ['__proto__']: 1 } } }]
})
const cleaned = child(checkGlb('x.glb', kept).clean)
assert.deepEqual(cleaned.nodes, [{ mesh: 0 }]); assert(!('extensions' in cleaned)); assert.deepEqual(Object.keys(cleaned.materials[0]).sort(), ['doubleSided', 'extensions', 'name', 'pbrMetallicRoughness']); assert.deepEqual(cleaned.materials[0].extensions, { KHR_materials_ior: { ior: 1.4 } })
assert.deepEqual(checkGlb('x.glb', checkGlb('x.glb', kept).clean).clean, checkGlb('x.glb', kept).clean) // cleaning twice changes nothing
assert.notEqual((await check(manifest(), { 'captain.glb': kept })).files['captain.glb'], kept) // and that is what is kept
bad(/inside itself/, glb((g) => { g.nodes[0].children = [0] }))
bad(/inside itself/, glb((g) => { g.nodes[0].children = [1]; g.nodes.push({ children: [2] }, { children: [1] }) }))
bad(/in two places/, glb((g) => { g.scenes[0].nodes = Array(400).fill(0) }))
bad(/deep/, glb((g) => { g.nodes = Array.from({ length: 300 }, (_, i) => (i < 299 ? { children: [i + 1] } : { mesh: 0 })) }))
bad(/outside the file/, glb((g) => { g.accessors[0].byteOffset = -1e9 }))
bad(/outside the file/, glb((g) => { g.bufferViews[0].byteOffset = '0' }))
bad(/not there/, glb((g) => { g.nodes[0].mesh = 99 }))
bad(/materials; the most/, glb((g) => { g.materials = Array(5000).fill({}) }))
bad(/only triangles/, glb((g) => { g.meshes[0].primitives[0].mode = 5 }))
bad(/too much data/, glb((g) => { g.bufferViews.push({ buffer: 0, byteLength: 1_200_000 }); g.accessors.push(...Array(50).fill({ bufferView: 1, componentType: 5126, count: 100_000, type: 'VEC3' })) }, Buffer.alloc(1_200_000))) // 1 MB in the file, 60 MB on the graphics card
bad(/not a number/, glb(() => {}, (() => { const b = Buffer.alloc(44); b.writeFloatLE(NaN, 4); return b })()))
bad(/points it does not have/, glb((g) => { g.bufferViews.push({ buffer: 0, byteOffset: 36, byteLength: 6 }); g.accessors.push({ bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }); g.meshes[0].primitives[0].indices = 1 }, (() => { const b = Buffer.alloc(44); b.writeUInt16LE(60000, 36); return b })()))
bad(/does not fit together/, glb((g) => { g.animations[0] = { channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }], samplers: [{ input: 1, output: 0 }] }; g.accessors.push({ bufferView: 0, componentType: 5126, count: 3, type: 'SCALAR' }) }))
assert(!/[\x00-\x1f\x1b]/.test((await check(manifest({ animations: { idle: ['\x1b[2J\n::error::x'] } }))).problems[0])) // it is printed in a terminal and in GitHub's log
// Broken in a thousand ways: always an answer, and what passes is something three.js can read to the end.
const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
let seed = 7; const any = n => { seed = (seed * 48271) % 2147483647; return seed % n }
const junk = [null, -1, 0, 1, 1e308, '0', '__proto__', [], {}, true, 1.5, [0, 0, 0], [0], 'data:,x']
const rich = (g) => { g.nodes = [{ children: [1], name: 'a' }, { mesh: 0, translation: [0, 1, 0] }]; g.materials = [{ name: 'M', emissiveFactor: [0, 0, 0], pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] } }]; g.meshes[0].primitives[0].material = 0; g.accessors.push({ bufferView: 0, componentType: 5126, count: 3, type: 'SCALAR' }); g.animations[0] = { name: 'Sit', channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }], samplers: [{ input: 1, output: 0, interpolation: 'LINEAR' }] } }
let passed = 0; const { error, warn } = console; console.error = console.warn = () => {} // three.js grumbles about what the file lacks
for (let i = 0; i < 1500; i++) {
  const b = glb((g) => { rich(g); for (let n = 1 + any(2); n--;) { let o = g; for (;;) { const keys = Object.keys(o); if (!keys.length) break; const k = keys[any(keys.length)]; if (o[k] && typeof o[k] === 'object' && any(4)) { o = o[k]; continue } o[k] = junk[any(junk.length)]; break } } })
  const { clean, problems } = checkGlb('x.glb', b)
  assert.equal(!clean, problems.length > 0)
  if (!clean) continue
  passed++
  const read = await Promise.race([new GLTFLoader().parseAsync(clean.buffer, ''), new Promise(r => setTimeout(r, 2000, null))])
  assert(read?.scene, 'three.js could not read a file that passed')
}
Object.assign(console, { error, warn })
assert(passed > 100 && passed < 1400, `${passed} of 1500 passed`)
const png = Buffer.alloc(44); png.writeUInt32BE(0x89504E47, 0); png.writeUInt32BE(40000, 16); png.writeUInt32BE(40000, 20)
bad(/40000 × 40000/, glb((g) => { g.images = [{ bufferView: 0, mimeType: 'image/png' }] }, png))

for (const s of CREW_STATES) assert(s === 'idle' || CREW_FALLBACK[s].includes('idle') || s === 'ended', `${s} ends without "idle"`)
// Random: always the same for one agent, evenly shared, and a new theme only takes agents, it never swaps the others around.
const ids = ['', 'a--crewdeck-theme-cat', 'folder--goose']; const got = {}
for (let i = 0; i < 3000; i++) {
  const who = `session-${i}`; const id = crewDraw(who, ids); got[id] = (got[id] ?? 0) + 1
  assert.equal(crewDraw(who, [...ids].reverse()), id)
  assert([id, 'b--new'].includes(crewDraw(who, [...ids, 'b--new'])))
}
for (const id of ids) assert(got[id] > 850 && got[id] < 1150, `Random gives "${id}" ${got[id]} of 3000`)
// The agreed repository name, and every entry of the shipped list.
assert.deepEqual(crewRepo('someone/crewdeck-theme-space-cats'), { author: 'someone', name: 'Space Cats' })
for (const r of ['someone/crewdeck-cat', 'someone/crewdeck-theme-', 'someone/crewdeck-theme-Cat', 'someone/crewdeck-theme-a--b', 'crewdeck-theme-cat', 'a/b/crewdeck-theme-cat']) assert.equal(crewRepo(r), null, r)
for (const t of JSON.parse(readFileSync(new URL('../crew-themes.json', import.meta.url), 'utf8')).themes) {
  assert(crewRepo(t.repo), `crew-themes.json: "${t.repo}" must be owner/crewdeck-theme-<name>`)
  assert(/^[0-9a-f]{40}$/.test(t.commit), `crew-themes.json: ${t.repo} needs a full commit`)
  const picture = `public/crew-themes/${t.repo.toLowerCase().replace('/', '--')}.webp`
  const file = new URL(`../${picture}`, import.meta.url)
  assert(existsSync(file), `${t.repo} needs a picture: ${picture}`)
  const bytes = readFileSync(file)
  assert(bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' && bytes.length <= 60_000, `${picture} must be a .webp of at most 60 KB`)
}
console.log('crewTheme: ok')
