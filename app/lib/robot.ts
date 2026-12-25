// The 3D Crew robots (three.js): the captain (a session's main agent) and the bolt (a subagent), drawn from code, no
// model files. A Crew theme puts another character on the same stage (crewPuppet.ts). The captain has a big body and a small face; the bolt is a small round one with a big
// head, two shiny eyes and two feelers. Cartoon shading, ink outlines, stubby rubber arms, a head on a spring. Loaded only when a robot is shown. Browsers allow about 16 WebGL contexts per
// page, so one renderer draws every robot into its own cell and copies the cell to the robot's 2D canvas. There is one
// model of each kind, posed again for each robot. The moves are in robotMoves.ts.
import {
  AmbientLight, BackSide, CapsuleGeometry, CircleGeometry, Color, ConeGeometry, DataTexture, DirectionalLight, Group, LatheGeometry, Mesh,
  MeshBasicMaterial, MeshToonMaterial, NearestFilter, PerspectiveCamera, RedFormat, Scene, Shape, ShapeGeometry, SphereGeometry, TorusGeometry, Vector2, Vector3, WebGLRenderer
} from 'three'
import type { BufferGeometry, Material, Object3D } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { blend, fullPose, movesOf } from './robotMoves'
import type { Eye, Move, Pose, RobotKind } from './robotMoves'
import { loadPuppet, type Puppet, type PuppetMove } from './crewPuppet'
import { themeBroken, themeWorks, tryTheme } from './themeGuard'
import type { CrewTheme } from '#shared/crewTheme'

const TAU = Math.PI * 2
const INK = '#292524'

// ---------- materials: three flat tones, and an outline ----------
export const tones = new DataTexture(new Uint8Array([150, 215, 255, 255]), 4, 1, RedFormat)
tones.minFilter = tones.magFilter = NearestFilter
tones.needsUpdate = true
const toon = (color: string) => new MeshToonMaterial({ color, gradientMap: tones })
const flat = (color: string, opacity = 1) => new MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1 })
/** The outline is the same shape seen from inside, moved out along its normals: equally thick whatever the scale. */
export function outline(width: number) {
  const m = new MeshBasicMaterial({ color: INK, side: BackSide })
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
      #ifdef USE_SKINNING
        vec3 outward = -transformedNormal; // three.js turned it round for a back side
      #else
        vec3 outward = normalMatrix * normal;
      #endif
      mvPosition.xyz += normalize(outward) * ${width.toFixed(4)};
      gl_Position = projectionMatrix * mvPosition;`)
  }
  m.customProgramCacheKey = () => `outline${width}`
  return m
}
const THICK = outline(0.036)
const THIN = outline(0.022)

// ---------- shapes ----------
type XYZ = [number, number, number]
function mesh(g: BufferGeometry, m: Material, at: XYZ = [0, 0, 0], line: Material | null = null, scale: number | XYZ = 1) {
  const o = new Mesh(g, m)
  if (line) o.add(new Mesh(g, line))
  o.position.set(...at)
  if (typeof scale === 'number') o.scale.setScalar(scale)
  else o.scale.set(...scale)
  return o
}
const group = (...items: Object3D[]) => { const g = new Group(); g.add(...items); return g }
const turned = <T extends Object3D>(o: T, x: number, y = 0, z = 0) => { o.rotation.set(x, y, z); return o }
const ball = new SphereGeometry(1, 28, 20)
const box = (w: number, h: number, d: number, r = 0.03) => new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001))
/** Turned from an outline [radius, height], with soft edges so the ink line has no gaps. */
const lathe = (points: number[][], n = 36) => new LatheGeometry(points.map(([x, y]) => new Vector2(x, y)), n)
/** A round slab with soft edges, standing on its axis. */
function puck(r: number, h: number, b = 0.02) {
  const edge = (cy: number, from: number) => [0, 1, 2, 3].map((i) => { const a = from + i / 3 * Math.PI / 2; return [r - b + b * Math.cos(a), cy + b * Math.sin(a)] })
  return lathe([[0, -h / 2], ...edge(-h / 2 + b, -Math.PI / 2), ...edge(h / 2 - b, 0), [0, h / 2]])
}
/** A thick line between two points of the picture plane. */
function bar(m: Material, x1: number, y1: number, x2: number, y2: number, r: number, line: Material | null = null) {
  const o = mesh(new CapsuleGeometry(r, Math.hypot(x2 - x1, y2 - y1), 4, 10), m, [(x1 + x2) / 2, (y1 + y2) / 2, 0], line)
  o.rotation.z = Math.atan2(y2 - y1, x2 - x1) - Math.PI / 2
  return o
}
const arc = (m: Material, r: number, tube: number, from: number, angle: number, line: Material | null = null) => turned(mesh(new TorusGeometry(r, tube, 8, 28, angle), m, [0, 0, 0], line), 0, 0, from)

// ---------- one robot model ----------
interface Rig { root: Group, pose: (p: Pose, t: number, tint: Color, shell: Color | null, sway: number) => void }
const FLOOR = -1.25

function buildRig(kind: RobotKind): Rig {
  const captain = kind === 'captain'
  const white = toon('#fafaf9')
  const body = toon('#eceae7')
  const armMat = toon('#dcd9d5')
  const grey = toon('#a8a29e')
  const steel = toon('#6b6661')
  const wood = toon('#d97706')
  const lime = toon('#a3e635')
  const dark = flat('#1c1917')
  const paper = flat('#ffffff')
  const shell = captain ? white : toon('#bef264') // a subagent's head has the colour of its type
  const lit = flat('#bef264') // eyes, chest light, antenna: the status tint
  const eyeLit = captain ? lit : dark

  /** Two thick strokes that meet at the bottom. */
  const heart = (m: Material, k: number, line: Material | null = null) => group(bar(m, -0.42 * k, 0.3 * k, 0, -0.4 * k, 0.42 * k, line), bar(m, 0.42 * k, 0.3 * k, 0, -0.4 * k, 0.42 * k, line))

  // Body: a big box or a pear, that goes on below the picture.
  const torso = group(captain
    ? mesh(box(1.12, 1.7, 0.74, 0.2), body, [0, -0.93, 0], THICK)
    : mesh(lathe([[0, -1.8], [0.3, -1.78], [0.44, -1.6], [0.49, -1.2], [0.49, -0.9], [0.47, -0.65], [0.42, -0.42], [0.34, -0.23], [0.24, -0.11], [0.12, -0.05], [0, -0.04]]), body, [0, 0, 0], THICK, [1, 1, 0.86]))
  if (captain) torso.add(mesh(box(0.84, 0.085, 0.06, 0.02), lime, [0, -0.2, 0.355]), mesh(box(0.5, 0.27, 0.08, 0.05), dark, [0, -0.46, 0.36]), turned(mesh(puck(0.066, 0.05), lit, [0, -0.46, 0.41]), Math.PI / 2))
  // A subagent's chest: a square, circle or triangle, by the colour of its type.
  const marks = captain
    ? []
    : [
        mesh(box(0.17, 0.17, 0.06, 0.025), shell, [0, 0, 0], THIN),
        turned(mesh(puck(0.1, 0.06), shell, [0, 0, 0], THIN), Math.PI / 2),
turned(mesh(lathe([[0, -0.03], [0.12, -0.03], [0.135, 0], [0.12, 0.03], [0, 0.03]], 3), shell, [0, -0.02, 0], THIN), -Math.PI / 2)
      ]
  if (!captain) {
    const chest = turned(group(...marks), -0.15)
    chest.position.set(0, -0.5, 0.4)
    torso.add(chest)
  }
  // The neck is a spring: rings between body and head.
  const rings = [0, 1, 2, 3].map(() => turned(mesh(new TorusGeometry(0.105, 0.03, 8, 24), grey, [0, 0, 0], THIN), Math.PI / 2))

  // Head, turning round the neck.
  const head = new Group()
  const face = new Group()
  const feelers: Group[] = []
  /** Where the face is at a point of it: both are bent. */
  const bend = (x: number, y = 0) => captain ? -0.55 * x * x : 0.2 * (Math.sqrt(Math.max(0, 1 - (x / 0.46) ** 2 - (y / 0.335) ** 2)) - 1)
  const feeler = (x: number, y: number, dx: number, dy: number, r: number) => {
    const g = group(bar(toon(INK), 0, -0.03, dx * 0.8, dy * 0.8, 0.017), mesh(ball, lit, [dx, dy, 0], THICK, r))
    g.position.set(x, y, 0)
    feelers.push(g)
  }
  if (captain) {
    const dome = [[0, 0.72], [0.12, 0.712], [0.24, 0.68], [0.36, 0.62], [0.45, 0.54], [0.52, 0.43], [0.555, 0.3], [0.565, 0.16], [0.56, 0.08], [0.54, 0.045], [0.5, 0.03], [0.3, 0.03], [0, 0.03]]
    head.add(mesh(lathe(dome.reverse(), 48), white, [0, 0, 0], THICK, [1, 1, 0.86]))
    // A wide visor, bent round the helmet.
    const visor = box(0.88, 0.36, 0.2, 0.09)
    const v = visor.attributes.position!
    for (let i = 0; i < v.count; i++) v.setZ(i, v.getZ(i) - 0.55 * v.getX(i) ** 2)
    head.add(mesh(visor, dark, [0, 0.31, 0.49]))
    for (const s of [-1, 1]) head.add(mesh(ball, grey, [s * 0.6, 0.24, 0], THICK, 0.085))
    face.position.set(0, 0.31, 0.6)
    feeler(0, 0.7, 0, 0.27, 0.078)
  } else {
    const fine = new SphereGeometry(1, 72, 48) // a smooth line where the face comes out of the head
    head.add(mesh(ball, shell, [0, 0.43, 0], THICK, [0.61, 0.48, 0.5]), mesh(fine, toon(INK), [0, 0.39, 0.3], null, [0.49, 0.365, 0.255]), mesh(fine, white, [0, 0.39, 0.38], null, [0.46, 0.335, 0.2]))
    face.position.set(0, 0.39, 0.585)
    for (const s of [-1, 1]) feeler(s * 0.2, 0.87, s * 0.12, 0.15, 0.072)
  }
  head.add(face, ...feelers)

  // Eyes: lights on the captain's visor, large dark ones on a subagent's face. Each holds every shape; the pose shows one.
  const E = captain ? 1 : 1.25
  const coin = (m: Material, r: number, z = 0) => turned(mesh(puck(r, 0.02, 0.005), m, [0, 0, z]), Math.PI / 2)
  const eyes = (captain ? [-0.21, 0.21] : [-0.19, 0.19]).map((x, i) => {
    const L = 0.02
    const shiny = (k: number) => group(mesh(ball, dark, [0, 0, 0], null, [0.072 * k, 0.096 * k, 0.03]), mesh(ball, paper, [-0.02 * k, 0.036 * k, 0.026], null, [0.028 * k, 0.031 * k, 0.012]), mesh(ball, paper, [0.026 * k, -0.034 * k, 0.026], null, [0.013 * k, 0.014 * k, 0.01]))
    // Half an eye under a slanted lid; a subagent has an eyebrow too.
    const glare = (s: number) => {
      const g = group(mesh(new CircleGeometry(0.09, 24, Math.PI, Math.PI), eyeLit, [0, 0.03, 0]))
      if (!captain) g.add(mesh(ball, paper, [-0.02, -0.005, 0.01], null, [0.022, 0.02, 0.008]), bar(dark, -0.1, 0.055, 0.1, 0.055, 0.022))
      g.rotation.z = s * 0.42
      return g
    }
    const shapes: Record<Eye, Object3D> = {
      dot: captain ? coin(eyeLit, 0.072) : shiny(1),
      happy: arc(eyeLit, 0.075, L, 0, Math.PI),
      line: bar(eyeLit, -0.07, 0, 0.07, 0, L),
      x: group(bar(eyeLit, -0.06, -0.06, 0.06, 0.06, L), bar(eyeLit, -0.06, 0.06, 0.06, -0.06, L)),
      spin: arc(eyeLit, 0.075, L, 0, TAU * 0.7),
      wide: captain ? group(coin(eyeLit, 0.112), coin(dark, 0.04, 0.012)) : group(coin(dark, 0.108), coin(paper, 0.09, 0.008), coin(dark, 0.04, 0.016)),
      // > <
      squint: i === 0 ? group(bar(eyeLit, -0.055, 0.06, 0.055, 0, L), bar(eyeLit, -0.055, -0.06, 0.055, 0, L)) : group(bar(eyeLit, 0.055, 0.06, -0.055, 0, L), bar(eyeLit, 0.055, -0.06, -0.055, 0, L)),
      peek: i === 1 ? bar(eyeLit, -0.07, 0, 0.07, 0, L) : captain ? coin(eyeLit, 0.07) : shiny(0.9),
      angry: glare(i ? 1 : -1)
    }
    const g = group(...Object.values(shapes))
    shapes.happy.position.y = -0.03
    face.add(g)
    return { g, shapes, x }
  })
  const blush = [-1, 1].map(s => mesh(new CircleGeometry(1, 20), flat('#fb7185', 0.75), captain ? [s * 0.33, -0.095, -0.05] : [s * 0.3, -0.12, bend(0.3, 0.12) + 0.025], null, captain ? [0.055, 0.032, 1] : [0.066, 0.042, 1]))
  blush.forEach((b, i) => { b.rotation.y = (i ? 1 : -1) * (captain ? 0.35 : 0.5) })
  face.add(...blush)
  // A subagent's mouth goes with its eyes.
  const smile = arc(dark, 0.042, 0.014, Math.PI, Math.PI)
  const laugh = mesh(new CircleGeometry(0.075, 24, Math.PI, Math.PI), flat('#be123c'))
  const oh = coin(dark, 0.036)
  const frown = arc(dark, 0.042, 0.014, 0, Math.PI)
  const grit = group(mesh(box(0.13, 0.062, 0.012, 0.005), dark), mesh(box(0.108, 0.04, 0.014, 0.005), paper), ...[-0.027, 0, 0.027].map(x => mesh(box(0.007, 0.042, 0.018, 0.002), dark, [x, 0, 0])))
  grit.position.y = -0.13
  const mouths = [smile, laugh, oh, frown, grit]
  const mouthOf = (e: Eye) => e === 'happy' ? laugh : e === 'wide' || e === 'spin' ? oh : e === 'x' || e === 'squint' ? frown : e === 'angry' ? grit : smile
  smile.position.y = -0.09
  laugh.position.y = -0.075
  oh.position.y = -0.13
  frown.position.y = -0.15
  mouths.forEach((m) => { m.position.z = 0.012 })
  if (!captain) face.add(...mouths)

  // Arms: one stubby piece each, from the shoulder to where it points; they stretch like rubber.
  const ARM = 0.44
  const SX = captain ? 0.61 : 0.42
  const SHIFT = captain ? 0 : 0.17 // the poses are written for the captain's shoulders
  const limb = new CapsuleGeometry(0.1, ARM, 8, 18)
  const arms = ([-1, 1] as const).map(s => ({ s, limb: mesh(limb, captain ? armMat : shell, [0, 0, 0], THICK), hand: new Group() }))
  const all = group(torso, ...rings, head, ...arms.flatMap(a => [a.limb, a.hand]))
  const squash = group(all)
  squash.position.y = FLOOR
  all.position.y = -FLOOR
  const root = group(squash)

  // ---------- props ----------
  const props: Partial<Record<keyof Pose, Object3D>> = {}
  const put = (k: keyof Pose, o: Object3D, parent: Object3D = all) => { props[k] = o; parent.add(o); return o }
  // Keyboard, tilted towards you.
  const keyMat = toon('#e7e5e4')
  const caps: Mesh[] = []
  const deck = group(mesh(box(0.98, 0.09, 0.4, 0.035), steel, [0, 0, 0], THICK))
  const cap = box(0.09, 0.05, 0.09, 0.016)
  for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) { const k = mesh(cap, keyMat, [-0.395 + c * 0.113, 0.055, -0.115 + r * 0.115]); caps.push(k); deck.add(k) }
  deck.position.set(0, -0.78, 0.7)
  deck.rotation.x = 0.7
  put('keys', deck)
  // Hammer in the right hand, and the plank it strikes.
  put('hammer', group(bar(wood, 0, -0.06, 0, 0.36, 0.034, THIN), mesh(box(0.38, 0.2, 0.2, 0.045), steel, [0, 0.42, 0], THICK)), arms[1]!.hand)
  const plank = group(mesh(box(0.8, 0.13, 0.32, 0.03), wood, [0, 0, 0], THICK), mesh(puck(0.045, 0.1), grey, [0, 0.1, 0], THIN))
  plank.position.set(0.12, -0.92, 0.66)
  const flash = flat('#fde047')
  const spark = group(...[0.2, 0.9, 1.57, 2.25, 2.95].map(a => bar(flash, Math.cos(a) * 0.16, Math.sin(a) * 0.16, Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.022, THIN)))
  spark.position.set(0.12, -0.8, 0.86)
  put('spark', spark)
  // Pneumatic drill held in the middle.
  const drill = group(bar(steel, -0.26, 0.2, 0.26, 0.2, 0.05, THICK), mesh(box(0.24, 0.36, 0.22, 0.05), toon('#fbbf24'), [0, 0, 0], THICK), bar(grey, 0, -0.2, 0, -0.46, 0.035, THIN))
  drill.position.set(0, -0.52, 0.72)
  put('drill', drill)
  // Magnifying glass.
  put('lens', group(bar(wood, 0, -0.02, 0, 0.2, 0.04, THIN), mesh(new TorusGeometry(0.245, 0.035, 10, 36), steel, [0, 0.47, 0], THIN), mesh(new CircleGeometry(0.24, 32), flat('#bae6fd', 0.35), [0, 0.47, 0])), arms[1]!.hand)
  // Clipboard, and a pencil in the right hand.
  const ruled = flat('#a8a29e')
  const board = group(mesh(box(0.56, 0.66, 0.05, 0.03), toon('#fef3c7'), [0, 0, 0], THICK), mesh(box(0.2, 0.1, 0.09, 0.03), steel, [0, 0.33, 0.01], THIN), ...[0.16, 0.05, -0.06, -0.17].map((y, i) => bar(ruled, -0.17, y, i % 2 ? 0.06 : 0.17, y, 0.014)))
  board.children.slice(2).forEach((b) => { b.position.z = 0.03 })
  board.position.set(-0.08, -0.66, 0.66)
  put('board', board)
  const pencil = turned(group(bar(toon('#f59e0b'), 0, 0, 0, 0.24, 0.036, THIN), turned(mesh(new ConeGeometry(0.036, 0.08, 10), dark, [0, -0.07, 0]), Math.PI)), 0.4, 0, -0.6)
  arms[1]!.hand.add(pencil)
  // Yo-yo on a string.
  const string = mesh(box(0.014, 1, 0.014, 0.004), dark)
  const disc = turned(group(turned(mesh(puck(0.13, 0.1, 0.04), toon('#f43f5e'), [0, 0, 0], THICK), Math.PI / 2), turned(mesh(puck(0.05, 0.13, 0.02), paper), Math.PI / 2)), 0, 0.3)
  put('yoyo', group(string, disc))
  // Lines of speed behind the runner.
  const wind = [0, 1, 2, 3].map(i => bar(paper, -0.12 - i % 2 * 0.06, 0, 0.12, 0, 0.018))
  put('wind', group(...wind), root)

  // Signs beside the head: they stay upright while the robot moves.
  const signs = new Group()
  root.add(signs)
  const badge = (m: Material, ...marks: Object3D[]) => { const g = group(turned(mesh(puck(0.19, 0.08, 0.03), m, [0, 0, 0], THICK), Math.PI / 2), ...marks); marks.forEach((k) => { k.position.z += 0.06 }); g.position.set(-0.67, 0.62, 0.3); return g }
  const amber = toon('#fbbf24')
  put('bang', badge(amber, bar(dark, 0, 0.095, 0, -0.01, 0.026), mesh(ball, dark, [0, -0.1, 0], null, 0.03)), signs)
  const q = badge(toon('#ffedd5'), arc(dark, 0.055, 0.022, -Math.PI / 2, Math.PI * 1.45), bar(dark, 0, -0.01, 0, -0.03, 0.022), mesh(ball, dark, [0, -0.105, 0], null, 0.028))
  q.children[1]!.position.y = 0.045
  put('ask', q, signs)
  put('check', badge(toon('#22c55e'), bar(paper, -0.085, 0, -0.025, -0.065, 0.026), bar(paper, -0.025, -0.065, 0.09, 0.07, 0.026)), signs)
  // "hi!" in a speech bubble.
  const hi = group(mesh(box(0.52, 0.32, 0.1, 0.05), toon('#ffffff'), [0, 0, 0], THICK), bar(dark, -0.15, 0.085, -0.15, -0.085, 0.022), arc(dark, 0.042, 0.021, 0, Math.PI), bar(dark, -0.066, -0.015, -0.066, -0.085, 0.022), bar(dark, 0.035, 0.02, 0.035, -0.085, 0.022), mesh(ball, dark, [0.035, 0.09, 0], null, 0.027), bar(dark, 0.14, 0.085, 0.14, -0.015, 0.024), mesh(ball, dark, [0.14, -0.082, 0], null, 0.028))
  hi.children[2]!.position.set(-0.108, -0.015, 0)
  hi.children.slice(1).forEach((k) => { k.position.z += 0.06 })
  hi.position.set(-0.6, 0.62, 0.3)
  put('hi', hi, signs)
  // Hourglass: turned over every 4 seconds.
  const cone = (m: Material, y: number, down: boolean, k: number, line: Material | null) => turned(mesh(new ConeGeometry(0.115 * k, 0.16 * k, 20), m, [0, y, 0], line), down ? Math.PI : 0)
  const sand = toon('#fbbf24')
  const upper = cone(sand, 0.082, true, 0.86, null)
  const lower = cone(sand, -0.082, false, 0.86, null)
  const pane = flat('#e0f2fe', 0.55)
  const glass = group(mesh(puck(0.15, 0.06), wood, [0, 0.19, 0], THIN), mesh(puck(0.15, 0.06), wood, [0, -0.19, 0], THIN), cone(pane, 0.08, true, 1, null), cone(pane, -0.08, false, 1, null), upper, lower)
  glass.position.set(0.7, 0.62, 0.3)
  put('glass', glass, signs)
  const bubbles = [0.045, 0.062, 0.088].map((r, i) => mesh(ball, paper, [(captain ? 0.57 : 0.63) + i * 0.06, 0.48 + i * 0.13, 0.3], THIN, r))
  put('dots', group(...bubbles), signs)
  // Light bulb over the head.
  const bulb = group(mesh(ball, flat('#fde047'), [0, 0.03, 0], THICK, 0.14), mesh(puck(0.07, 0.09), grey, [0, -0.13, 0], THIN), ...[0.35, 0.95, 1.57, 2.2, 2.8].map(a => bar(paper, Math.cos(a) * 0.2, 0.03 + Math.sin(a) * 0.2, Math.cos(a) * 0.27, 0.03 + Math.sin(a) * 0.27, 0.014)))
  bulb.position.set(-0.62, 0.62, 0.3)
  put('bulb', bulb, signs)
  const zMat = toon('#ffffff')
  const zs = [0, 1, 2].map(() => group(bar(zMat, -0.07, 0.08, 0.07, 0.08, 0.026, THIN), bar(zMat, 0.07, 0.08, -0.07, -0.08, 0.026, THIN), bar(zMat, -0.07, -0.08, 0.07, -0.08, 0.026, THIN)))
  put('zzz', group(...zs), signs)
  const puffs = [0, 1, 2].map(() => mesh(ball, toon('#d6d3d1'), [0, 0, 0], THIN))
  put('smoke', group(...puffs), signs)
  const bits = Array.from({ length: 18 }, (_, i) => mesh(box(0.1, 0.065, 0.014, 0.006), flat(['#f43f5e', '#fbbf24', '#38bdf8', '#a3e635', '#ffffff'][i % 5]!)))
  put('confetti', group(...bits), signs)
  // The snore bubble at the visor, and the butterfly.
  put('bubble', mesh(ball, flat('#e0f2fe', 0.7), captain ? [0.14, 0.16, 0.62] : [0.1, 0.27, 0.68], THIN), head)
  const wingMat = flat('#f472b6')
  const wings = [-1, 1].map((s) => { const g = group(mesh(ball, wingMat, [s * 0.075, 0.035, 0], THIN, [0.075, 0.06, 0.014]), mesh(ball, wingMat, [s * 0.055, -0.045, 0], THIN, [0.05, 0.042, 0.014])); return g })
  put('bug', group(...wings, bar(dark, 0, 0.05, 0, -0.05, 0.016)), signs)

  // Three balls to juggle, a barbell, a mug, a flag, a present, a telescope, a balloon.
  const balls = ['#f43f5e', '#fbbf24', '#38bdf8'].map(c => mesh(ball, toon(c), [0, 0, 0], THICK, 0.1))
  put('juggle', group(...balls))
  const weights = [-1, 1].flatMap(s => [turned(mesh(puck(0.24, 0.12, 0.04), steel, [s * 0.66, 0, 0], THICK), 0, 0, Math.PI / 2), turned(mesh(puck(0.16, 0.1, 0.03), toon('#f43f5e'), [s * 0.79, 0, 0], THICK), 0, 0, Math.PI / 2)])
  const barbell = put('barbell', group(bar(grey, -0.7, 0, 0.7, 0, 0.035, THIN), ...weights))
  const steam = [-0.05, 0.05].map(x => bar(paper, x, 0.2, x + 0.02, 0.3, 0.014))
  put('mug', group(mesh(puck(0.13, 0.24, 0.03), toon('#38bdf8'), [0, 0.04, 0.04], THICK), mesh(new TorusGeometry(0.07, 0.022, 8, 20), toon('#38bdf8'), [0.15, 0.04, 0.04], THIN), ...steam), arms[1]!.hand)
  const cloth = mesh(box(0.42, 0.28, 0.03, 0.012), toon('#f43f5e'), [0.22, 0.5, 0], THIN)
  put('flag', group(bar(wood, 0, -0.1, 0, 0.62, 0.024, THIN), cloth), arms[1]!.hand)
  const wrap = toon('#f472b6')
  const cover = group(mesh(box(0.56, 0.12, 0.42, 0.03), wrap, [0, 0, 0], THICK), mesh(box(0.1, 0.13, 0.43, 0.01), lime), arc(lime, 0.07, 0.026, 0, TAU, THIN), arc(lime, 0.07, 0.026, 0, TAU, THIN))
  cover.children[2]!.position.set(-0.08, 0.12, 0)
  cover.children[3]!.position.set(0.08, 0.12, 0)
  const inside = heart(toon('#f43f5e'), 0.15, THICK)
  const gift = put('gift', group(mesh(box(0.5, 0.34, 0.38, 0.03), wrap, [0, -0.2, 0], THICK), mesh(box(0.1, 0.34, 0.39, 0.01), lime, [0, -0.2, 0]), cover, inside))
  const tube = (r: number, l: number, z: number, m: Material) => turned(mesh(puck(r, l, 0.02), m, [0, 0, z], THIN), Math.PI / 2)
  const scope = put('scope', group(tube(0.085, 0.2, 0.1, steel), tube(0.105, 0.2, 0.27, wood), tube(0.13, 0.2, 0.44, steel), turned(mesh(new CircleGeometry(0.1, 24), flat('#bae6fd'), [0, 0, 0.545]), 0)), head)
  scope.position.set(0.2, captain ? 0.31 : 0.4, 0.58)
  const thread = mesh(box(0.012, 1, 0.012, 0.004), paper)
  const balloon = group(mesh(ball, toon('#f43f5e'), [0, 0, 0], THICK, [0.2, 0.24, 0.2]), mesh(ball, paper, [-0.08, 0.1, 0.17], null, [0.03, 0.045, 0.01]), mesh(new ConeGeometry(0.04, 0.05, 12), toon('#f43f5e'), [0, -0.26, 0], THIN))
  put('balloon', group(thread, balloon))
  // Power: golden hair, and an aura of two pictures that take turns.
  const gold = toon('#facc15')
  const top = captain ? 0.6 : 0.74
  const spikes = [[-0.42, -0.14, 0.95, 0.34], [-0.24, 0.02, 0.5, 0.46], [0, 0.08, 0.06, 0.56], [0.24, 0.02, -0.42, 0.48], [0.42, -0.14, -0.9, 0.34], [-0.12, 0, 0.2, 0.36], [0.13, -0.01, -0.2, 0.36]] as const
  put('hair', group(...spikes.map(([x, y, a, h], i) => { const g = turned(group(mesh(lathe([[0, -0.08], [0.13, -0.07], [0.15, 0], [0.12, h * 0.4], [0.06, h * 0.75], [0.015, h], [0, h + 0.01]], 16), gold, [0, 0, 0], THICK)), 0, 0, a); g.position.set(x, y, i > 4 ? 0.2 : 0); return g })), head).position.y = top
  const blaze = (k: number, shift: number) => {
    const s = new Shape()
    const n = 26
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * (1.2 - 1.4 * i / n)
      const r = i % 2 ? 0.8 : 1.02 + 0.12 * Math.sin(i * 2.1 + shift)
      const x = Math.cos(a - (i % 2 ? 0 : 0.05 * Math.sign(Math.cos(a)))) * r * k * 0.98
      const y = Math.sin(a) * r * k * 1.12 - 0.15
      if (i) s.lineTo(x, y)
      else s.moveTo(x, y)
    }
    s.lineTo(0.8 * k, -1.6)
    s.lineTo(-0.8 * k, -1.6)
    return new ShapeGeometry(s)
  }
  const auras = [0, 2.4].map(d => group(mesh(blaze(1.03, d), flat('#f59e0b'), [0, 0, -0.03]), mesh(blaze(0.97, d), flat('#fde047')), mesh(blaze(0.82, d + 1), flat('#fef9c3'), [0, 0, 0.03])))
  put('aura', group(...auras), root).position.z = -0.7
  // Keys that fly off, a saw with its dust, beams from the eyes.
  const flying = [0, 1, 2, 3, 4].map(() => mesh(box(0.11, 0.07, 0.11, 0.018), keyMat, [0, 0, 0], THIN))
  put('caps', group(...flying))
  const blade = (k: number) => { const s = new Shape(); s.moveTo(-0.08, 0.1 + k); s.lineTo(-0.86 - k, 0.03 + k); s.lineTo(-0.86 - k, -0.05 - k); for (let i = 0; i < 12; i++) { s.lineTo(-0.86 + i * 0.065 + 0.033, -0.12 - k); s.lineTo(-0.86 + i * 0.065 + 0.065, -0.05 - k) } return new ShapeGeometry(s) }
  const saw = put('saw', group(mesh(blade(0.024), flat(INK)), mesh(blade(0), flat('#d6d3d1'), [0, 0, 0.01]), mesh(box(0.2, 0.26, 0.09, 0.04), wood, [0, 0, 0], THICK)), arms[1]!.hand)
  saw.position.z = 0.12
  saw.rotation.z = 0.36
  const dust = group(...[0, 1, 2, 3, 4, 5].map(() => mesh(ball, toon('#fcd34d'), [0, 0, 0], THIN)))
  all.add(dust)
  const cones = eyes.map(e => { const s = new Shape(); s.moveTo(-0.03, 0); s.lineTo(0.03, 0); s.lineTo(0.26, -1.7); s.lineTo(-0.26, -1.7); return mesh(new ShapeGeometry(s), flat('#fef08a', 0.6), [e.x, 0, 0.06]) })
  put('beam', group(...cones), face)
  // Music, hearts, stars round the head, a spider on its thread, a small ghost.
  const noteMat = toon('#ffffff')
  const tunes = [0, 1, 2].map(() => group(mesh(ball, noteMat, [-0.03, -0.07, 0], THIN, [0.055, 0.042, 0.04]), bar(noteMat, 0.016, -0.06, 0.016, 0.09, 0.014, THIN), bar(noteMat, 0.016, 0.09, 0.08, 0.05, 0.018, THIN)))
  put('notes', group(...tunes), signs)
  const hearts = [0, 1, 2].map(() => heart(toon('#f43f5e'), 0.13, THIN))
  put('hearts', group(...hearts), signs)
  const star = (k: number) => { const s = new Shape(); for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5; const r = (i % 2 ? 0.5 : 1) * k; if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(0, r) } return new ShapeGeometry(s) }
  const stars = [0, 1, 2, 3].map(() => group(mesh(star(0.15), flat(INK)), mesh(star(0.1), flash, [0, 0, 0.01])))
  put('stars', group(...stars), signs)
  const spiderMat = toon('#7c3aed')
  const line = mesh(box(0.012, 1, 0.012, 0.004), paper)
  const spider = group(...[-1, 1].flatMap(s => [0.09, 0.02, -0.05].flatMap(y => [bar(dark, s * 0.08, y * 0.6, s * 0.18, y + 0.05, 0.013), bar(dark, s * 0.18, y + 0.05, s * 0.21, y - 0.05, 0.013)])), mesh(ball, spiderMat, [0, 0, 0], THICK, 0.11), ...[-0.04, 0.04].flatMap(x => [mesh(ball, paper, [x, 0.015, 0.09], null, 0.036), mesh(ball, dark, [x, 0.01, 0.118], null, 0.017)]))
  put('spider', group(line, spider), signs)
  const sheet = lathe([[0.1, -0.2], [0.17, -0.21], [0.18, -0.16], [0.165, 0], [0.14, 0.1], [0.09, 0.165], [0.04, 0.185], [0, 0.19]])
  const ghost = put('ghost', group(mesh(sheet, white, [0, 0, 0], THICK), ...[-0.055, 0.055].map(x => mesh(ball, dark, [x, 0.05, 0.15], null, [0.02, 0.03, 0.02])), mesh(ball, dark, [0, -0.02, 0.165], null, [0.018, 0.022, 0.01]), ...[-1, 1].map(s => mesh(ball, white, [s * 0.18, -0.03, 0.04], THIN, 0.045))), signs)

  // ---------- posing ----------
  const from = new Vector3()
  const to = new Vector3()
  const dir = new Vector3()
  const UP = new Vector3(0, 1, 0)
  function reach(a: typeof arms[number], x: number, y: number, z: number) {
    from.set(a.s * SX, -0.27, 0.06)
    to.set(x - a.s * SHIFT, y, z)
    dir.copy(to).sub(from)
    const len = Math.min(0.95, Math.max(0.36, dir.length()))
    dir.normalize()
    to.copy(from).addScaledVector(dir, len)
    a.limb.position.copy(from).add(to).multiplyScalar(0.5)
    a.limb.quaternion.setFromUnitVectors(UP, dir)
    a.limb.scale.set(1, len / ARM, 1)
    a.hand.position.copy(to)
  }

  function pose(p: Pose, t: number, tint: Color, shellColor: Color | null, sway: number) {
    root.position.set(p.x, p.y, p.z)
    root.rotation.set(p.lean, 0, -p.tilt)
    squash.rotation.y = p.turn
    squash.scale.set(1 - p.squash * 0.6, 1 + p.squash, 1 - p.squash * 0.6)
    head.position.y = p.pop + 0.015
    head.rotation.set(p.nod, p.yaw, -p.roll, 'YXZ')
    rings.forEach((r, i) => { r.position.y = -0.09 + (p.pop + 0.13) * i / 3; r.visible = p.pop > -0.1 })
    feelers.forEach((f, i) => { f.rotation.z = Math.max(-1.3, Math.min(1.3, sway - p.droop * 0.9 * (captain ? (p.roll < 0 ? -1 : 1) : i ? 1 : -1))) })
    if (shellColor) shell.color.copy(shellColor)
    // Blue (Explore) a circle, violet (Plan) a triangle, the others a square.
    const c = shell.color
    const mark = c.b < Math.max(c.r, c.g) ? 0 : c.g > c.r ? 1 : 2
    marks.forEach((m, i) => { m.visible = i === mark })
    lit.color.copy(tint).multiplyScalar(0.25 + 0.75 * p.glow)

    // A blink every few seconds, on top of the move.
    const b = t % 3.7
    const lid = b < 0.16 ? Math.abs(b - 0.08) / 0.08 : 1
    for (const e of eyes) {
      for (const k in e.shapes) e.shapes[k as Eye].visible = k === p.eye
      const looks = p.eye === 'dot' || p.eye === 'wide' || p.eye === 'peek'
      const x = p.lookX * (looks ? 1 : 0.3)
      const y = p.lookY * (looks ? 1 : 0.3)
      const ex = e.x + x * (captain ? 0.085 : 0.05)
      const ey = y * (captain ? 0.07 : 0.045)
      e.g.position.set(ex, ey, bend(ex, ey) + (captain ? 0 : 0.012))
      e.g.rotation.y = ex * 0.8
      const open = Math.max(0.1, p.eye === 'dot' ? p.open * lid : p.eye === 'happy' || p.eye === 'line' ? 1 : p.open)
      const big = E * (p.lens > 0.5 && e.x < 0 ? 1 : p.big) // only the eye behind the glass is large
      e.g.scale.set(big, big * open, 1)
      e.shapes.spin.rotation.z = -t * 6
    }
    for (const m of blush) m.visible = !captain || p.eye === 'happy'
    for (const m of mouths) m.visible = m === mouthOf(p.eye)

    reach(arms[0]!, p.lx, p.ly, p.lz)
    reach(arms[1]!, p.rx, p.ry, p.rz)
    arms[1]!.hand.rotation.z = p.grip

    for (const k in props) {
      const o = props[k as keyof Pose]!
      const w = p[k as keyof Pose] as number
      o.visible = w > 0.02
      if (o.visible) o.scale.setScalar(w)
    }
    pencil.visible = p.board > 0.02 && p.rz > 0.8
    if (p.keys > 0.02) {
      const n = Math.floor(t * 10)
      caps.forEach((c, i) => { const on = (n * 7) % 24 === i || (n * 11 + 5) % 24 === i; c.material = on ? lit : keyMat; c.position.y = on ? 0.035 : 0.055 })
    }
    if (p.spark > 0.02) spark.position.set(p.drill > 0.5 ? 0 : 0.12, p.drill > 0.5 ? -1.02 : -0.8, 0.86)
    if (p.board > 0.02) board.rotation.set(-0.35, 0, 0.06 + Math.PI * p.flip)
    if (p.yoyo > 0.02) {
      const h = arms[1]!.hand.position
      string.position.set(h.x, h.y - p.string / 2, h.z + 0.08)
      string.scale.set(1, p.string, 1)
      disc.position.set(h.x, h.y - p.string - 0.1, h.z + 0.08)
      disc.rotation.z = p.string * 14
    }
    if (p.wind > 0.02) wind.forEach((w, i) => { const f = (t * 1.9 + i * 0.27) % 1; w.position.set(-0.55 - 0.6 * f, [0.5, 0.1, -0.35, -0.75][i]!, -0.5); w.scale.setScalar(0.5 + 0.9 * Math.sin(f * Math.PI)) })
    for (const k of ['bang', 'ask', 'check', 'hi', 'bulb'] as const) if (props[k]!.visible) { props[k]!.rotation.set(0, 0, 0.12 * Math.sin(t * 5)); props[k]!.scale.multiplyScalar(1 + 0.08 * Math.sin(t * 9)) }
    if (p.glass > 0.02) {
      const f = (t % 4) / 4
      const run = Math.min(1, f / 0.84)
      const turn = f < 0.84 ? 0 : (f - 0.84) / 0.16
      glass.rotation.z = Math.PI * turn * turn * (3 - 2 * turn)
      upper.scale.setScalar(Math.max(0.01, 1 - run))
      lower.scale.setScalar(Math.max(0.01, run))
    }
    if (p.dots > 0.02) bubbles.forEach((m, i) => { m.scale.setScalar([0.045, 0.062, 0.088][i]! * (0.6 + 0.5 * Math.max(0, Math.sin(t * 4 - i * 0.9)))) })
    for (const [w, list] of [[p.zzz, zs], [p.notes, tunes], [p.hearts, hearts]] as const) if (w > 0.02) list.forEach((z, i) => { const f = (t / 3.6 + i / 3) % 1; z.position.set(0.5 + 0.3 * f + 0.05 * Math.sin(f * 9), 0.44 + 0.46 * f, 0.35); z.rotation.z = 0.3 * Math.sin(f * 7); z.scale.setScalar(Math.sin(f * Math.PI) * (0.6 + 0.7 * f) + 0.001) })
    if (p.smoke > 0.02) puffs.forEach((s, i) => { const f = (t / 2 + i / 3) % 1; s.position.set((captain ? 0.44 : 0.54) + 0.2 * f + 0.05 * Math.sin(i * 2 + f * 5), 0.62 + 0.4 * f, 0); s.scale.setScalar(0.11 * Math.sin(f * Math.PI) + 0.001) })
    if (p.bubble > 0.02) props.bubble!.scale.setScalar(0.05 + 0.15 * p.blow)
    if (p.confetti > 0.02) bits.forEach((c, i) => {
      const f = (t * 0.55 + i * 0.137) % 1
      c.position.set(Math.sin(i * 2.4) * (0.5 + 0.5 * f), 1.05 - 1.7 * f, 0.35 + 0.3 * Math.cos(i * 1.7))
      c.rotation.set(t * 5 + i, t * 3 + i * 2, i)
      c.scale.setScalar(Math.sin(f * Math.PI))
    })
    if (p.bug > 0.02) {
      props.bug!.position.set(p.bugX, p.bugY, 0.45)
      props.bug!.rotation.z = -p.bugX * 0.4
      props.bug!.scale.multiplyScalar(1.4)
      wings.forEach((w, i) => { w.rotation.y = (i ? -1 : 1) * (0.2 + 0.9 * Math.abs(Math.sin(t * 11))) })
    }
    if (p.juggle > 0.02) balls.forEach((b, i) => {
      const f = (t / 1.5 + i / 3) % 1
      const g = f < 0.5 ? f * 2 : f * 2 - 1
      const side = f < 0.5 ? 1 : -1
      b.position.set(side * (0.84 * g - 0.42), -0.3 + 5 * g * (1 - g), 0.72 - 0.1 * side)
    })
    const [left, right] = [arms[0]!.hand.position, arms[1]!.hand.position]
    if (p.barbell > 0.02) {
      barbell.position.set((left.x + right.x) / 2, (left.y + right.y) / 2, right.z + 0.1)
      barbell.rotation.z = Math.atan2(right.y - left.y, right.x - left.x)
    }
    steam.forEach((s, i) => { s.position.y = 0.25 + 0.02 * Math.sin(t * 5 + i * 2); s.rotation.z = 0.35 * Math.sin(t * 3 + i * 2) })
    if (p.flag > 0.02) { cloth.rotation.y = 0.45 * Math.sin(t * 9); cloth.scale.x = 0.94 + 0.06 * Math.sin(t * 11) }
    if (p.gift > 0.02) {
      gift.position.set(0, right.y + 0.1, right.z + 0.14)
      cover.position.set(0.14 * p.lid, 0.02 + 0.3 * p.lid, 0)
      cover.rotation.z = -0.5 * p.lid
      inside.position.set(-0.06 * p.lid, -0.16 + 0.34 * p.lid, 0.02)
      inside.scale.setScalar(0.5 + 0.5 * p.lid)
      inside.visible = p.lid > 0.05
    }
    if (p.balloon > 0.02) {
      const bx = right.x + 0.05 * Math.sin(t * 1.3)
      const by = right.y + 0.86
      balloon.position.set(bx, by, right.z)
      balloon.rotation.z = -0.1 * Math.sin(t * 1.3)
      thread.position.set((bx + right.x) / 2, right.y + 0.3, right.z)
      thread.scale.y = 0.6
    }
    if (p.stars > 0.02) stars.forEach((s, i) => { const a = t * 3 + i * TAU / 4; s.position.set(0.72 * Math.cos(a), 0.72 + 0.08 * Math.sin(a * 2), 0.72 * Math.sin(a)); s.rotation.z = t * 2 + i })
    if (p.spider > 0.02) {
      const y = 1.4 - 1.25 * p.drop
      spider.position.set(0.3, y, 0.85)
      spider.rotation.z = 0.15 * Math.sin(t * 2.4)
      line.position.set(0.3, (y + 1.6) / 2, 0.85)
      line.scale.y = 1.6 - y
    }
    if (p.ghost > 0.02) {
      ghost.position.set(0.56 + 0.08 * Math.sin(t * 1.7), 0.2 + 0.56 * p.rise, 0.45)
      ghost.rotation.z = 0.16 * Math.sin(t * 1.7)
    }
    if (p.aura > 0.02) {
      auras.forEach((a, i) => { a.visible = Math.floor(t * 9) % 2 === i })
      props.aura!.scale.set(p.aura * (1 + 0.02 * Math.sin(t * 31)), p.aura * (1 + 0.04 * Math.sin(t * 23)), 1)
    }
    if (p.caps > 0.02) flying.forEach((c, i) => {
      const f = (t * 1.3 + i / 5) % 1
      const side = i % 2 ? 1 : -1
      c.position.set(side * (0.12 + i * 0.05 + 0.75 * f), -0.7 + 4.6 * f * (1 - f) * (0.8 + 0.1 * i), 0.8)
      c.rotation.set(t * 9 + i, t * 6, i)
      c.scale.setScalar(p.caps * Math.min(1, 6 * f, 6 * (1 - f)) + 0.001)
    })
    dust.visible = p.saw > 0.5
    if (dust.visible) dust.children.forEach((d, i) => { const f = (t * 1.8 + i / 6) % 1; d.position.set(0.02 - (0.1 + 0.07 * i) * f, -0.82 + 0.5 * f - 0.9 * f * f, 0.95); d.scale.setScalar(0.032 * Math.sin(f * Math.PI) + 0.001) })
    if (p.beam > 0.02) cones.forEach((c, i) => { c.position.x = eyes[i]!.g.position.x; c.position.y = eyes[i]!.g.position.y; c.rotation.z = 0.32 * Math.sin(t * 2.6) })
    plank.visible = p.saw > 0.02 || p.spark > 0.02 || (p.hammer > 0.02 && p.lz > 0.4)
  }
  arms[1]!.hand.add(pencil)
  all.add(plank)
  return { root, pose }
}

// ---------- the stage: one renderer for every robot ----------
/** The colour of eyes, chest light and antenna: lime; red when it failed. */
export const tintOf = (state: string) => new Color(state === 'failed' ? '#f87171' : state === 'unresponsive' ? '#fdba74' : '#bef264')
const FPS = 30
const FADE = 0.55

export interface Robot { setTheme: (t: CrewTheme | null) => void, setState: (s: string) => void, setColor: (c?: string) => void, setVisible: (v: boolean) => void, resize: () => void, remove: () => void }
interface Actor {
  kind: RobotKind, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, state: string, color: Color | null
  /** The moves still to come in this round. */
  next: Move[], move: Move, since: number, until: number, from: Pose | null, tint: Color, tintFrom: Color, seen: boolean, dirty: boolean, offset: number
  /** The antenna swings after the head: its angle, speed, and where the head was. */
  sway: number, swayV: number, headAt: number
  /** From a Crew theme: its character (null while it loads, then nothing is drawn), what it acts out now, and what it comes from. */
  theme: CrewTheme | null, puppet: Puppet | null, act: { move: PuppetMove, next: PuppetMove[], from: { move: PuppetMove, t: number } | null } | null
}

/** Light and camera; also for the pictures of scripts/crew-theme-pictures.mjs. */
export function createScene() {
  const scene = new Scene()
  const sun = new DirectionalLight('#ffffff', 2.05)
  sun.position.set(-1.6, 2.6, 3.4)
  scene.add(sun, new AmbientLight('#ffffff', 1.09))
  const camera = new PerspectiveCamera(24.5, 1, 0.1, 20)
  camera.position.set(0, 0.2, 5.6)
  camera.lookAt(0, 0, 0)
  return { scene, camera }
}

let stage: ReturnType<typeof createStage> | null = null
function createStage() {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(1)
  renderer.autoClear = false
  renderer.setScissorTest(true)
  const { scene, camera } = createScene()
  const rigs = { captain: buildRig('captain'), bolt: buildRig('bolt') }
  for (const r of Object.values(rigs)) { r.root.visible = false; scene.add(r.root) }

  const actors = new Set<Actor>()
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const tint = new Color()
  let raf = 0
  let last = 0

  function poseAt(a: Actor, now: number): Pose {
    const p = fullPose(a.move, now - a.since)
    return a.from ? blend(a.from, p, (now - a.since) / FADE) : p
  }
  function changePuppet(a: Actor, puppet: Puppet, state: string, now: number) {
    const all = puppet.movesOf(state)
    const before = a.act
    const next = a.state !== state || !before?.next.length ? all.filter(m => m !== before?.move).sort(() => Math.random() - 0.5) : before.next
    const move = still ? all[0]! : next.pop() ?? all[0]!
    a.act = { move, next, from: before && a.since ? { move: before.move, t: now - a.since } : null }
    // Whole rounds of the animation, at least six seconds.
    a.until = now + (move.length ? Math.ceil(6 / move.length) * move.length : 6 + Math.random() * 3)
  }
  function change(a: Actor, state: string, now: number) {
    if (a.puppet) changePuppet(a, a.puppet, state, now)
    const all = movesOf(a.kind, state)
    // Every move of a status is shown once, in random order, before one comes back.
    if (a.state !== state || !a.next.length) a.next = all.filter(m => m !== a.move).sort(() => Math.random() - 0.5)
    a.from = a.since ? poseAt(a, now) : null
    a.tintFrom.copy(a.tint)
    a.tint = tintOf(state)
    a.state = state
    a.move = still ? all[0]! : a.next.pop()!
    a.since = now
    if (!a.puppet) a.until = now + 6 + Math.random() * 3
    a.dirty = true
  }

  function frame(ms: number) {
    raf = requestAnimationFrame(frame)
    if (ms - last < 1000 / FPS - 2) return
    last = ms
    const now = ms / 1000
    const list: Actor[] = []
    for (const a of actors) {
      if (!a.since) change(a, a.state, now)
      if (!a.seen || !a.canvas.width || (a.theme && !a.puppet)) continue
      if (!still && now > a.until) change(a, a.state, now)
      if (!still || a.dirty) list.push(a)
      a.dirty = false
    }
    if (!list.length) return
    // Cells side by side in one drawing, then one copy each: a drawing per robot would wait for the GPU every time.
    const cell = Math.max(...list.map(a => a.canvas.width))
    const cols = Math.max(1, Math.min(list.length, Math.floor(2048 / cell)))
    const w = cols * cell
    const h = Math.ceil(list.length / cols) * cell
    const el = renderer.domElement
    if (el.width < w || el.height < h) renderer.setSize(Math.max(el.width, w), Math.max(el.height, h), false)
    list.forEach((a, i) => {
      const size = a.canvas.width
      const x = (i % cols) * cell
      const y = Math.floor(i / cols) * cell
      renderer.setViewport(x, y, size, size)
      renderer.setScissor(x, y, size, size)
      renderer.clear()
      const f = still || !a.from ? 1 : Math.min(1, (now - a.since) / FADE)
      if (a.puppet && a.act) {
        const t = now - a.since
        const puppet = a.puppet
        try {
          puppet.pose(still ? { move: a.act.move, t: a.act.move.length / 2 } : { move: a.act.move, t }, f < 1 ? a.act.from : null, f, a.state, tint.copy(a.tintFrom).lerp(a.tint, f), a.color)
          puppet.root.visible = true
          renderer.render(scene, camera)
          const theme = a.theme!
          if (!shown.has(theme)) { shown.add(theme); setTimeout(() => themeWorks(theme), 3000) }
        } catch (err) { noTheme(a, a.theme!, err) } // one bad character must not stop the others
        puppet.root.visible = false
        return
      }
      const rig = rigs[a.kind]
      const p = still ? fullPose(a.move, 1) : poseAt(a, now)
      const at = p.roll + p.tilt - p.x * 1.4
      a.swayV += (at - a.headAt) * 9 - a.sway * 7 - a.swayV * 0.16
      a.sway = Math.max(-0.9, Math.min(0.9, a.sway + a.swayV / FPS))
      a.headAt = at
      rig.pose(p, still ? 1 : now + a.offset, tint.copy(a.tintFrom).lerp(a.tint, f), a.color, still ? 0 : a.sway)
      rig.root.visible = true
      renderer.render(scene, camera)
      rig.root.visible = false
    })
    list.forEach((a, i) => {
      const size = a.canvas.width
      a.ctx.clearRect(0, 0, size, size)
      a.ctx.drawImage(el, (i % cols) * cell, el.height - Math.floor(i / cols) * cell - size, size, size, 0, 0, size, size)
    })
  }

  // One character per theme and kind, posed again for each agent, like the robots.
  const puppets = new Map<string, Promise<Puppet>>()
  const shown = new WeakSet<CrewTheme>()
  /** The robot instead. */
  function noTheme(a: Actor, theme: CrewTheme, err: unknown) {
    console.warn(`[crew theme] ${theme.name} could not be shown:`, err)
    themeBroken(theme)
    puppets.delete(`${theme.id} ${theme.version} ${a.kind}`)
    if (a.theme === theme) setTheme(a, null)
  }
  function setTheme(a: Actor, theme: CrewTheme | null) {
    if (theme && !tryTheme(theme)) theme = null
    a.theme = theme
    a.puppet = a.act = a.from = null
    a.since = 0
    a.next = []
    a.dirty = true
    if (!theme) return
    const key = `${theme.id} ${theme.version} ${a.kind}`
    if (!puppets.has(key)) {
      puppets.set(key, loadPuppet(theme, a.kind).then((p) => { p.root.visible = false; scene.add(p.root); return p }))
    }
    puppets.get(key)!.then((p) => {
      if (a.theme === theme) { a.puppet = p; a.since = 0; a.dirty = true }
    }, err => noTheme(a, theme!, err))
  }

  return {
    add(canvas: HTMLCanvasElement, kind: RobotKind, state: string, color: string | undefined, theme: CrewTheme | null): Robot {
      const a: Actor = {
        kind, canvas, ctx: canvas.getContext('2d')!, state, color: color ? new Color(color) : null, next: [], move: movesOf(kind, state)[0]!, since: 0, until: 0, from: null,
        tint: tintOf(state), tintFrom: tintOf(state), seen: true, dirty: true, offset: Math.random() * 20,
        sway: 0, swayV: 0, headAt: 0, theme: null, puppet: null, act: null
      }
      if (theme) setTheme(a, theme)
      // Drawn at twice the size on any screen: smoother edges.
      const resize = () => { const n = canvas.clientWidth * 2; if (n && n !== canvas.width) { canvas.width = canvas.height = n; a.dirty = true } }
      resize()
      actors.add(a)
      if (!raf) raf = requestAnimationFrame(frame)
      return {
        setTheme: t => setTheme(a, t),
        setState: (s) => { if (s !== a.state) change(a, s, performance.now() / 1000) },
        setColor: (c) => { a.color = c ? new Color(c) : null; a.dirty = true },
        setVisible: (v) => { a.seen = v; a.dirty = true },
        resize,
        remove: () => { actors.delete(a); if (!actors.size) { cancelAnimationFrame(raf); raf = 0 } }
      }
    }
  }
}

/** Put a robot on a canvas. Throws when the browser has no WebGL. */
export function addRobot(canvas: HTMLCanvasElement, kind: RobotKind, state: string, color?: string, theme: CrewTheme | null = null): Robot {
  stage ??= createStage()
  return stage.add(canvas, kind, state, color, theme)
}
