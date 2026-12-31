// The Office view's room (OfficeView.vue): five desks on a floor, walls with a skyline, plants and a lounge, made of
// boxes and balls in code (from basyrun's Hero HQ prototype). It holds no characters: the Crew characters are drawn
// by the robot stage (robot.ts) on top of it, so every Crew theme, the robots and reduced motion work here as in Crew.
// The room is drawn only when something changes (size, a status light, light/dark, a lost WebGL context back), not every frame.
import { BoxGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, Scene, SphereGeometry, Vector3, WebGLRenderer } from 'three'
import type { BufferGeometry, Material } from 'three'
import { DESKS } from './officeLayout'


interface Palette { bg: number, base: number, tile: [number, number], wall: number, side: number, edge: number, window: number, glass: number, towers: [number, number], lit: [number, number], star: number, moon: number, wood: number, top: number, screen: number, rug: number, sofa: [number, number, number], table: number, mug: number, leaves: number[], pot: [number, number], stripe: [number, number] }
const DARK: Palette = {
  bg: 0x10142a, base: 0x17192e, tile: [0x343956, 0x383e60], wall: 0x252942, side: 0x17192e, edge: 0x575d83, window: 0x59629a, glass: 0x171944,
  towers: [0x434681, 0x545692], lit: [0xffd596, 0x67f5ef], star: 0xf4e7ff, moon: 0xffb997, wood: 0xa06c56, top: 0xfbc398, screen: 0x24324b,
  rug: 0x222b49, sofa: [0x6550a1, 0xa57ee6, 0x9582d8], table: 0xe9ad76, mug: 0xe9e7ff, leaves: [0x35c197, 0x0f947a, 0x8ce6a0, 0x38b982, 0x28a2a2],
  pot: [0xef9262, 0xffcf97], stripe: [0xb5a1ff, 0x67f5ef]
}
const LIGHT: Palette = {
  bg: 0xf5f5f4, base: 0xd6d3d1, tile: [0xe7e5e4, 0xdedbd8], wall: 0xc9c4ee, side: 0xb7b0e3, edge: 0x8b86b8, window: 0x8f97cf, glass: 0xbfe6ff,
  towers: [0x8e95c9, 0x7d84bb], lit: [0xfff3c4, 0xffffff], star: 0xffffff, moon: 0xffe08a, wood: 0xb07a5c, top: 0xfcd9b6, screen: 0x3a4766,
  rug: 0xd9d2f5, sofa: [0x7d66c2, 0xb393ef, 0xa592e4], table: 0xe9ad76, mug: 0xffffff, leaves: [0x2fa884, 0x13866e, 0x6fcf88, 0x2e9d6f, 0x238c8c],
  pot: [0xe57f4e, 0xf7bd84], stripe: [0x8b74e8, 0x2bb5c9]
}

export interface Room {
  /** Draws the room; `lights[i]` is the status colour of desk i, null for an empty desk. */
  draw: (lights: (string | null)[]) => void
  resize: (width: number, height: number) => void
  /** A point of the room in pixels of the canvas. */
  toScreen: (x: number, y: number, z: number) => { x: number, y: number }
  /** Pixels per unit of the room, for the size of the characters on it. */
  scale: () => number
  /** `release`: also give the WebGL context back (the canvas is going away). Not when the same canvas gets a new room:
   *  a released context can't be had again from that canvas. */
  dispose: (release?: boolean) => void
}

/** The room on `canvas`. Throws when the browser has no WebGL. */
export function createRoom(canvas: HTMLCanvasElement, dark: boolean): Room {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  const c = dark ? DARK : LIGHT
  const scene = new Scene()
  scene.background = new Color(c.bg)
  const sun = new DirectionalLight(0xfff0db, 1.98)
  sun.position.set(-4, 8, 5)
  scene.add(new HemisphereLight(0xfff7fa, dark ? 0x8790fe : 0xd6d3f5, dark ? 1.75 : 2.1), sun)
  const camera = new OrthographicCamera(-8, 8, 5, -5, 0.1, 100)
  const cube = new BoxGeometry()
  const orb = new SphereGeometry(1, 12, 10)
  const mats = new Map<string, Material>()
  const own: Material[] = []

  function part(col: number, x: number, y: number, z: number, w: number, h: number, d: number, g: BufferGeometry = cube, lit = false) {
    const key = `${col}:${lit}`
    if (!mats.has(key)) mats.set(key, lit ? new MeshBasicMaterial({ color: col }) : new MeshStandardMaterial({ color: col, roughness: 0.84 }))
    const o = new Mesh(g, mats.get(key)!)
    o.scale.set(w, h, d)
    o.position.set(x, y, z)
    scene.add(o)
    return o
  }
  const line = (col: number, x: number, y: number, z: number, w: number, h: number, d: number) => part(col, x, y, z, w, h, d, cube, true)
  /** A light of its own, to take a desk's status colour. */
  function light(x: number, y: number, z: number, w: number, h: number, d: number) {
    const m = new MeshBasicMaterial({ color: 0xffffff })
    own.push(m)
    const o = new Mesh(cube, m)
    o.scale.set(w, h, d)
    o.position.set(x, y, z)
    scene.add(o)
    return m
  }
  function plant(x: number, z: number, r: number) {
    part(c.pot[0], x, 0.26 * r, z, 0.59 * r, 0.56 * r, 0.59 * r)
    part(c.pot[1], x, 0.55 * r, z, 0.67 * r, 0.12 * r, 0.67 * r)
    for (let i = -2; i <= 2; i++) part(c.leaves[i + 2]!, x + i * 0.11 * r, (1.13 - Math.abs(i) * 0.103) * r, z - i * 0.11 * r, 0.15 * r, 0.476 * r, 0.165 * r, orb).rotation.set(0, Math.PI / 4, -i * 0.365, 'YXZ') // the fan faces the camera
  }

  // Floor, back wall with three windows on a skyline, side wall with light strips
  part(c.base, 0, -0.36, 0, 14.6, 0.63, 9.65)
  line(c.stripe[0], 0, -0.28, 4.84, 14.33, 0.063, 0.024)
  for (let i = -8; i <= 8; i++) for (let j = -5; j <= 5; j++) part((i + j) % 2 ? c.tile[0] : c.tile[1], i * 0.85, -0.038, j * 0.865, 0.838, 0.076, 0.853)
  part(c.wall, 0, 1.815, -4.71, 14.58, 3.73, 0.22)
  part(c.side, -7.19, 1.807, 0, 0.2, 3.74, 9.6)
  for (let k = 0; k < 3; k++) {
    const x = (k - 1) * 4.68
    part(c.window, x, 2, -4.52, 4.49, 2.93, 0.19)
    line(c.glass, x, 2, -4.407, 4.28, 2.7, 0.04)
    for (let j = 0; j < 16; j++) {
      const h = 0.18 + (0.5 + 0.5 * Math.sin(j * 1.4 + k * 25)) * 0.84
      part(j % 2 ? c.towers[0] : c.towers[1], x - 1.97 + j * 0.257, 0.66 + h / 2, -4.355, 0.249, h, 0.07)
      if (j % 3 !== 0) line(j % 2 ? c.lit[0] : c.lit[1], x - 1.97 + j * 0.257, 0.58 + h, -4.312, 0.12, 0.063, 0.02)
    }
    if (dark) for (let j = 0; j < 19; j++) line(c.star, x - 1.92 + (j * 1.901 + k) % 3.82, 1.85 + (j * 0.853 + k * 1.23) % 1.37, -4.36, 0.033, 0.033, 0.02)
    line(c.stripe[1], x, 0.54, -4.26, 4.2, 0.052, 0.081)
  }
  part(c.moon, 3.82, 2.54, -4.318, 0.51, 0.51, 0.052, orb, true)
  for (let j = 0; j < 7; j++) line(j % 2 ? c.stripe[0] : c.stripe[1], -7.055, 2.15, -3.6 + j * 1.12, 0.065, 1.92, 0.054)
  plant(-6.41, -3.64, 1.39); plant(6.48, -3.6, 1.25); plant(-6.13, 3.72, 1.24); plant(6.6, 4.15, 0.8)
  // Lounge, open to the camera
  part(c.rug, 5.38, 0.03, 2.33, 2.65, 0.055, 3.58)
  part(c.sofa[0], 4.59, 0.43, 2.11, 0.86, 0.71, 2.88)
  part(c.sofa[1], 4.18, 0.86, 2.11, 0.26, 1.19, 2.93)
  for (let i = 0; i < 3; i++) part(c.sofa[2], 4.67, 0.846, 1.18 + 0.94 * i, 0.809, 0.182, 0.906)
  part(c.table, 5.88, 0.52, 2.09, 0.889, 0.128, 1.617)
  part(c.base, 5.88, 0.26, 2.09, 0.346, 0.52, 0.999)
  part(c.pot[1], 5.88, 0.72, 2.25, 0.24, 0.283, 0.242)

  // Desks: a bench, a screen to the left, a keyboard and a mug; the front rail and the screen take the status colour
  const desks = DESKS.map(([x, z]) => {
    part(c.rug, x, 0.03, z + 0.075, 3.57, 0.053, 2.988)
    for (const s of [-1, 1]) {
      part(c.edge, x + s * 1.268, 0.396, z + 0.556, 0.159, 0.792, 0.709)
      part(c.base, x + s * 1.268, 0.099, z + 0.556, 0.481, 0.103, 0.79)
    }
    part(c.wood, x, 0.81, z + 0.567, 3.108, 0.16, 0.963)
    part(c.top, x, 0.914, z + 0.567, 3.169, 0.114, 0.984)
    const rail = light(x, 0.81, z + 1.061, 2.978, 0.078, 0.049)
    part(c.base, x - 0.972, 1.21, z + 0.613, 0.094, 0.48, 0.102)
    part(c.base, x - 0.972, 1.48, z + 0.603, 1.027, 0.689, 0.092)
    const panel = light(x - 0.972, 1.48, z + 0.656, 0.917, 0.583, 0.026)
    part(c.screen, x - 0.972, 1.48, z + 0.683, 0.841, 0.509, 0.034)
    for (let j = 0; j < 4; j++) line(j % 2 ? c.stripe[1] : c.stripe[0], x - 1.16 + j * 0.041, 1.63 - j * 0.102, z + 0.703, 0.308 + 0.075 * j, 0.031, 0.018)
    part(c.base, x + 0.123, 1.006, z + 0.577, 0.821, 0.081, 0.278)
    part(c.mug, x + 1.123, 1.113, z + 0.607, 0.238, 0.301, 0.239)
    return { lights: [rail, panel] }
  })

  // True isometric: the same distance along x, y and z, so both walls and every edge of the floor run at 30° on screen.
  camera.position.set(20, 20, 20)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const v = new Vector3()
  // The room's outline as the camera sees it: floor corners, and the tops of the two walls.
  const seen = [[-7.3, -0.68, 4.83], [7.3, -0.68, 4.83], [7.3, -0.68, -4.83], [7.3, 3.68, -4.83], [-7.3, 3.68, -4.83], [-7.3, 3.68, 4.83]]
    .map(([x, y, z]) => v.set(x!, y!, z!).applyMatrix4(camera.matrixWorldInverse).clone())
  const [minX, maxX, minY, maxY] = [Math.min(...seen.map(p => p.x)), Math.max(...seen.map(p => p.x)), Math.min(...seen.map(p => p.y)), Math.max(...seen.map(p => p.y))]
  const MARGIN = 0.3
  let w = 1
  let h = 1
  /** The whole room in the middle of the canvas, whatever its shape. */
  function aim() {
    const aspect = w / h
    const half = Math.max((maxY - minY) / 2 + MARGIN, ((maxX - minX) / 2 + MARGIN) / aspect)
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2
    camera.left = cx - aspect * half
    camera.right = cx + aspect * half
    camera.top = cy + half
    camera.bottom = cy - half
    camera.updateProjectionMatrix()
  }
  aim()
  // A lost WebGL context (GPU reset, too many contexts) clears the canvas. three.js rebuilds its state when the context
  // comes back, but nothing draws again until something changes: draw once at once.
  const restored = () => renderer.render(scene, camera)
  canvas.addEventListener('webglcontextrestored', restored)
  return {
    draw(lights) {
      desks.forEach((d, i) => {
        const col = lights[i]
        // An empty desk keeps its furniture, dimmed lights: the floor reads the same with one session or five.
        for (const m of d.lights) m.color.set(col ?? (dark ? 0x2a3052 : 0xc7c2e8))
      })
      renderer.render(scene, camera)
    },
    resize(width, height) {
      w = Math.max(1, width)
      h = Math.max(1, height)
      renderer.setSize(w, h, false)
      aim()
    },
    toScreen(x, y, z) {
      v.set(x, y, z).project(camera)
      return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h }
    },
    scale: () => h / (camera.top - camera.bottom),
    dispose(release = false) {
      canvas.removeEventListener('webglcontextrestored', restored)
      // Without this every mount keeps a context until garbage collection; at Chrome's limit (~16) the oldest is dropped,
      // which can be the robot stage's (robot.ts), and the Crew robots go blank.
      if (release) renderer.forceContextLoss()
      cube.dispose()
      orb.dispose()
      for (const m of [...mats.values(), ...own]) m.dispose()
      renderer.dispose()
    }
  }
}

/** The status colour (`--st-dot` of `.st-<key>`, the user's own colours included) as #rrggbb, for three.js. */
export function statusColor(host: HTMLElement, key: string): string {
  const probe = document.createElement('span')
  probe.className = `st-${key}`
  probe.style.color = 'var(--st-dot)'
  host.appendChild(probe)
  const css = getComputedStyle(probe).color
  probe.remove()
  // The browser may give oklch(): a canvas turns any colour it knows into red, green and blue.
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!ctx) return '#888888'
  ctx.fillStyle = '#888888'
  ctx.fillStyle = css
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map(n => n!.toString(16).padStart(2, '0')).join('')}`
}
