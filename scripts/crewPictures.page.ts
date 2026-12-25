// The page scripts/crew-theme-pictures.mjs opens in a hidden browser: draws a theme's animations with Crewdeck's own
// character code (crewPuppet.ts) and light (robot.ts), and sends the pictures back.
import { Color, WebGLRenderer } from 'three'
import type { CrewTheme } from '#shared/crewTheme'
import { loadPuppet, type PuppetMove } from '~/lib/crewPuppet'
import { createScene, tintOf } from '~/lib/robot'

interface Job { theme: CrewTheme, kinds: ('captain' | 'bolt')[], only: string[] }
const FRAMES = 7
const CELL = 170
const LABEL = 200
const ROWS = 8
/** More than this, in percent, is seen as a jump; good loops of our own themes stay under 0.5, a character that ends on the floor gives 50 to 60. */
const JUMP = 2
/** The circle of each status, as in main.css (dark). */
const FILL: Record<string, string> = {
  needs_approval: '#fe9a00', your_turn: '#c800de', thinking: '#7ccf00', planning: '#7ccf00', running_tool: '#009689', typing: '#009689', hammering: '#009689', searching: '#009689',
  waiting_subagent: '#0084d1', failed: '#e7000b', unresponsive: '#f54900', completed: '#0d542b', idle: '#44403b', ended: '#292524', stopped: '#292524'
}

const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
const { scene, camera } = createScene()
const send = (path: string, body: BodyInit) => fetch(path, { method: 'POST', body })

/** Does it end where it began? How much of the picture differs between its first and last moment, in percent of the circle. */
function seam(pose: (t: number) => void, length: number): number {
  const size = 128
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size }).getContext('2d', { willReadFrequently: true })!
  // Right at the end: a fast move already looks different one millisecond earlier.
  const [a, b] = [0, length - 1e-5].map((t) => {
    renderer.setSize(size, size, false)
    pose(t)
    renderer.render(scene, camera)
    c.fillStyle = '#808080'
    c.fillRect(0, 0, size, size)
    c.drawImage(renderer.domElement, 0, 0)
    return c.getImageData(0, 0, size, size).data
  }) as [Uint8ClampedArray, Uint8ClampedArray]
  let differ = 0
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 90) differ++
  return differ / (size * size * Math.PI / 4) * 100
}

async function draw({ theme, kinds, only }: Job) {
  for (const kind of kinds) {
    const wanted = kind === 'bolt' && theme.helper ? theme.helperAnimations : theme.animations
    const states = new Map<string, string[]>()
    for (const [state, names] of Object.entries(wanted)) for (const n of names) states.set(n, [...(states.get(n) ?? []), state])
    const names = [...states.keys()].filter(n => !only.length || only.includes(n))
    if (!names.length) continue
    // Each animation as a status of its own.
    const each = Object.fromEntries(names.map(n => [n, [n]]))
    const puppet = await loadPuppet({ ...theme, animations: each, helperAnimations: each }, kind)
    scene.add(puppet.root)
    const real = kind === 'captain' ? 106 : 60
    for (let page = 0; page * ROWS < names.length; page++) {
      const rows = names.slice(page * ROWS, page * ROWS + ROWS)
      const sheet = Object.assign(document.createElement('canvas'), { width: LABEL + FRAMES * CELL, height: rows.length * CELL })
      const g = sheet.getContext('2d')!
      g.fillStyle = '#1c1917'
      g.fillRect(0, 0, sheet.width, sheet.height)
      rows.forEach((name, y) => {
        const state = states.get(name)![0]!
        const move: PuppetMove = puppet.movesOf(name)[0]!
        const pose = (t: number) => puppet.pose({ move, t }, null, 1, name, tintOf(state), kind === 'bolt' ? new Color('#7dd3fc') : null)
        const circle = (t: number, x: number, top: number, size: number) => {
          renderer.setSize(size, size, false)
          pose(t)
          renderer.render(scene, camera)
          g.save()
          g.beginPath()
          g.arc(x + size / 2, top + size / 2, size / 2, 0, Math.PI * 2)
          g.clip()
          g.fillStyle = FILL[state] ?? '#44403b'
          g.fillRect(x, top, size, size)
          g.drawImage(renderer.domElement, x, top)
          g.restore()
        }
        const top = y * CELL
        for (let i = 0; i < FRAMES; i++) circle(move.once ? move.length * i / (FRAMES - 1) : move.length * i / FRAMES, LABEL + i * CELL + 3, top + 3, CELL - 6)
        g.fillStyle = '#ffffff'
        g.font = 'bold 15px sans-serif'
        g.fillText(name, 8, top + 20, LABEL - 16)
        g.font = '11px sans-serif'
        g.fillText(`${move.length.toFixed(1)} s${move.once ? ', once' : ''} · ${states.get(name)!.join(', ')}`, 8, top + 36, LABEL - 16)
        circle(move.length * 0.45, 8, top + 48, real) // as large as Crewdeck shows it
        const jump = move.once ? 0 : seam(pose, move.length)
        if (jump > JUMP) send('/note', `${kind === 'bolt' ? 'helper' : 'captain'}: "${name}" does not end where it began (${jump.toFixed(1)} % of the picture differs): it jumps each time it repeats`)
      })
      const png = await new Promise<Blob>(r => sheet.toBlob(b => r(b!)))
      await send(`/picture/${kind === 'bolt' ? 'helper' : 'captain'}-${page + 1}.png`, png)
    }
    puppet.root.removeFromParent()
  }
}

fetch('/job').then(r => r.json()).then(draw).then(() => send('/done', ''), e => send('/done', String(e?.stack ?? e)))
