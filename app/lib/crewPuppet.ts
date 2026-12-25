// A character from a Crew theme (a checked .glb, shared/crewTheme.ts) on the robots' stage (robot.ts). Its animations play
// by the clock of each agent; a status without one borrows another's, and a character with none is moved as a whole.
import { AnimationMixer, Box3, Color, Group, LoadingManager, LoopOnce, MathUtils, Mesh, MeshToonMaterial, SkinnedMesh, Vector3 } from 'three'
import type { AnimationAction, AnimationClip, Material, MeshStandardMaterial, Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { checkGlb, CREW_FALLBACK, type CrewState, type CrewTheme } from '#shared/crewTheme'
import { outline, tones } from './robot'

/** `clip` null: Crewdeck moves the whole character. `length` in seconds, 0 = no end. */
export interface PuppetMove { clip: AnimationClip | null, once: boolean, length: number }
interface At { move: PuppetMove, t: number }
export interface Puppet {
  root: Group
  movesOf: (state: string) => PuppetMove[]
  /** `now`, faded in over `from` (`w` 0 to 1). `tint`: eyes and lights of the status; `color`: the kind of subagent. */
  pose: (now: At, from: At | null, w: number, state: string, tint: Color, color: Color | null) => void
}

const SWAY: PuppetMove = { clip: null, once: false, length: 0 }
/** The whole character, when there is no animation: [up, tilt, lean, turn, squash]. */
function sway(state: string, t: number): [number, number, number, number, number] {
  const s = Math.sin
  if (state === 'failed') return [-0.08, 0.32 + 0.03 * s(t * 2), 0.1, 0, -0.04]
  if (state === 'needs_approval') { const j = Math.abs(s(t * 4)); return [0.16 * j, 0.06 * s(t * 4), 0, 0, 0.06 * j - 0.03] }
  if (state === 'your_turn' || state === 'completed') { const j = Math.abs(s(t * 2.4)); return [0.08 * j, 0.1 * s(t * 2.4), 0, 0, 0.04 * j] }
  if (state === 'running_tool' || state === 'typing' || state === 'hammering') return [0.03 * Math.abs(s(t * 7)), 0.03 * s(t * 7), 0.12, 0, 0.02 * s(t * 14)]
  if (state === 'searching' || state === 'waiting_subagent') return [0, 0, 0.05, 0.6 * s(t * 1.1), 0]
  if (state === 'thinking' || state === 'planning') return [0.02 * s(t * 1.6), 0.13 * s(t * 0.9), 0, 0.2 * s(t * 0.5), 0]
  return [0, 0.03 * s(t * 0.8), 0.04, 0, 0.02 * s(t * 1.5)]
}

export async function loadPuppet(theme: CrewTheme, kind: 'captain' | 'bolt'): Promise<Puppet> {
  const helper = kind === 'bolt' && !!theme.helper
  const file = helper ? theme.helper! : theme.captain
  const wanted = helper ? theme.helperAnimations : theme.animations
  const view = helper ? theme.helperView : theme.view
  const res = await fetch(`/api/crew-themes/${encodeURIComponent(theme.id)}/${encodeURIComponent(file)}?v=${theme.version}`)
  if (!res.ok) throw new Error(`the file did not load (${res.status})`)
  // Checked again, here too: it may have been installed by an older Crewdeck or changed since. The reader gets only the rebuilt file.
  const { clean, problems } = checkGlb(file, new Uint8Array(await res.arrayBuffer()))
  if (!clean) throw new Error(problems.join('; '))
  // Everything is inside the file: nothing else is fetched.
  const manager = new LoadingManager()
  manager.setURLModifier(url => (url.startsWith('blob:') ? url : 'data:,'))
  const gltf = await new GLTFLoader(manager).parseAsync(clean.buffer as ArrayBuffer, '')
  const model = gltf.scene as Object3D

  const tinted: { color: Color }[] = []
  const typed: { color: Color, own: Color }[] = []
  const made = new Map<Material, Material>()
  const line = outline(kind === 'captain' ? 0.03 : 0.034)
  const drop: Object3D[] = []
  const meshes: Mesh[] = []
  model.traverse((o: any) => {
    if (o.isLight || o.isCamera) drop.push(o) // the stage has its own
    else if (o.isMesh) meshes.push(o)
  })
  drop.forEach(o => o.removeFromParent())
  const material = (m: MeshStandardMaterial): Material => {
    if (!made.has(m)) {
      const cartoon = theme.style === 'cartoon' && m.type !== 'MeshBasicMaterial'
      const next = (cartoon ? new MeshToonMaterial({ name: m.name, color: m.color, map: m.map, gradientMap: tones, vertexColors: m.vertexColors, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, side: m.side, emissive: m.emissive, emissiveMap: m.emissiveMap }) : m) as Material & { color: Color }
      if (m.name === 'StatusColor') tinted.push(next)
      if (m.name === 'TypeColor') typed.push({ color: next.color, own: next.color.clone() })
      made.set(m, next)
    }
    return made.get(m)!
  }
  /** Shown and hidden by its size: a thing scaled to nothing would still be a dot of ink. */
  const sized: { mesh: Mesh, ink: Mesh | null, radius: number }[] = []
  for (const m of meshes) {
    const own = m.material as MeshStandardMaterial | MeshStandardMaterial[]
    m.material = Array.isArray(own) ? own.map(material) : material(own)
    m.frustumCulled = false // an animation may leave the box of the resting pose
    const skin = m as SkinnedMesh
    m.geometry.computeBoundingSphere()
    const size = skin.isSkinnedMesh ? null : { mesh: m, ink: null as Mesh | null, radius: m.geometry.boundingSphere!.radius }
    if (size) sized.push(size)
    const see = Array.isArray(own) ? own[0]! : own
    if (theme.style !== 'cartoon' || see.transparent || see.name.startsWith('NoOutline')) continue
    let ink: Mesh
    if (skin.isSkinnedMesh) { ink = new SkinnedMesh(m.geometry, line); (ink as SkinnedMesh).bind(skin.skeleton, skin.bindMatrix) } else ink = new Mesh(m.geometry, line)
    if (m.morphTargetInfluences) { ink.morphTargetInfluences = m.morphTargetInfluences; ink.morphTargetDictionary = m.morphTargetDictionary }
    ink.frustumCulled = false
    m.add(ink)
    if (size) size.ink = ink
  }

  // Any size of model fits the circle: the whole of it, in the middle, unless the theme says otherwise.
  model.updateMatrixWorld(true)
  const box = new Box3().setFromObject(model, true)
  const size = box.getSize(new Vector3())
  const centre = box.getCenter(new Vector3())
  const scale = Math.min(1.95 / (size.y || 1), 1.75 / (size.x || 1)) * view.zoom
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('the model has no size')
  const placed = new Group()
  placed.scale.setScalar(scale)
  model.position.sub(centre)
  placed.add(model)
  placed.rotation.y = MathUtils.degToRad(view.turn)
  placed.position.set(view.x, view.y, 0)
  const root = new Group()
  root.add(placed)

  const clips = new Map(gltf.animations.map(c => [c.name, c]))
  const moves = new Map<string, PuppetMove>()
  const moveOf = (name: string): PuppetMove[] => {
    const clip = clips.get(name)
    if (!clip) return []
    if (!moves.has(name)) moves.set(name, { clip, once: theme.once.includes(name), length: Math.max(clip.duration, 0.01) })
    return [moves.get(name)!]
  }
  const states = new Map<string, PuppetMove[]>()
  function movesOf(state: string): PuppetMove[] {
    if (!states.has(state)) {
      const from = [state, ...(CREW_FALLBACK[state as CrewState] ?? ['idle'])].find(s => wanted[s]?.some(n => clips.has(n)))
      states.set(state, from ? wanted[from]!.flatMap(moveOf) : [SWAY])
    }
    return states.get(state)!
  }

  const mixer = new AnimationMixer(model)
  function play(at: At, w: number) {
    const a: AnimationAction = mixer.clipAction(at.move.clip!)
    a.reset().play()
    if (at.move.once) { a.setLoop(LoopOnce, 1); a.clampWhenFinished = true }
    a.time = at.move.once ? Math.min(at.t, at.move.length) : at.t % at.move.length
    a.setEffectiveWeight(w)
  }
  function pose(now: At, from: At | null, w: number, state: string, tint: Color, color: Color | null) {
    const k = from ? w * w * (3 - 2 * w) : 1
    mixer.stopAllAction()
    // The same animation again: no fade, or it would fight itself.
    const old = from && from.move !== now.move ? from : null
    if (old?.move.clip) play(old, now.move.clip ? 1 - k : 1)
    if (now.move.clip) play(now, old?.move.clip ? k : 1)
    mixer.update(0)
    const [y, tilt, lean, turn, squash] = now.move.clip ? [0, 0, 0, 0, 0] : sway(state, now.t).map(v => v * k) as [number, number, number, number, number]
    root.position.y = y
    root.rotation.set(lean, turn, -tilt)
    root.scale.set(1 - squash * 0.6, 1 + squash, 1 - squash * 0.6)
    root.updateMatrixWorld(true)
    for (const s of sized) {
      const r = s.radius * s.mesh.matrixWorld.getMaxScaleOnAxis()
      if (s.ink) s.ink.visible = r > 0.03
    }
    for (const m of tinted) m.color.copy(tint)
    for (const m of typed) m.color.copy(color ?? m.own)
  }
  return { root, movesOf, pose }
}
