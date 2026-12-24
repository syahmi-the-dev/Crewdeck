// The moves of the 3D Crew robots (robot.ts draws them): five or more per state, small gags, and a robot changes between them.
// A move is a function of time (seconds) that returns only what differs from REST, so any two can be blended.
// Units: the picture is about 2.4 high, the neck at y 0, the front towards +z. "l" is the arm on the left of the picture.

export type Eye = 'dot' | 'happy' | 'line' | 'x' | 'spin' | 'wide' | 'squint' | 'peek' | 'angry'
export interface Pose {
  // Whole body: place (z is towards you), tilt, lean, turn, and squash (below 0) or stretch (above 0).
  x: number, y: number, z: number, tilt: number, lean: number, turn: number, squash: number
  // Head: nod (down is positive), yaw, roll; `pop` stretches the spring neck, below 0 the head sinks into the body.
  nod: number, yaw: number, roll: number, pop: number
  // Where the arms point; `grip` turns the right hand and what it holds.
  lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, grip: number
  // Eyes, and how far the antenna hangs.
  lookX: number, lookY: number, open: number, glow: number, big: number, droop: number, eye: Eye
  // Props, 0 (gone) to 1.
  keys: number, hammer: number, spark: number, lens: number, board: number, drill: number, yoyo: number, glass: number, wind: number
  dots: number, bulb: number, bang: number, hi: number, ask: number, check: number, zzz: number, bubble: number, bug: number, smoke: number, confetti: number
  juggle: number, barbell: number, mug: number, flag: number, gift: number, scope: number, balloon: number, notes: number, hearts: number, stars: number, spider: number, ghost: number
  aura: number, hair: number, caps: number, saw: number, beam: number
  // Moving parts of props: yo-yo string, clipboard turned over, bubble size, butterfly, lid of the present, spider's thread, how high the ghost is.
  string: number, flip: number, blow: number, bugX: number, bugY: number, lid: number, drop: number, rise: number
}

export const REST: Pose = {
  x: 0, y: 0, z: 0, tilt: 0, lean: 0, turn: 0, squash: 0, nod: 0, yaw: 0, roll: 0, pop: 0,
  lx: -0.74, ly: -0.72, lz: 0.08, rx: 0.74, ry: -0.72, rz: 0.08, grip: 0,
  lookX: 0, lookY: 0, open: 1, glow: 1, big: 1, droop: 0, eye: 'dot',
  keys: 0, hammer: 0, spark: 0, lens: 0, board: 0, drill: 0, yoyo: 0, glass: 0, wind: 0,
  dots: 0, bulb: 0, bang: 0, hi: 0, ask: 0, check: 0, zzz: 0, bubble: 0, bug: 0, smoke: 0, confetti: 0,
  juggle: 0, barbell: 0, mug: 0, flag: 0, gift: 0, scope: 0, balloon: 0, notes: 0, hearts: 0, stars: 0, spider: 0, ghost: 0,
  aura: 0, hair: 0, caps: 0, saw: 0, beam: 0,
  string: 0, flip: 0, blow: 0, bugX: 0, bugY: 0.8, lid: 0, drop: 0, rise: 0
}

export type Move = (t: number) => Partial<Pose>

/** A sine that repeats every `s` seconds. */
const wave = (t: number, s: number, shift = 0) => Math.sin((t / s + shift) * Math.PI * 2)
/** 0 → 1 → 0, always positive: taps, hops. */
const hop = (t: number, s: number, shift = 0) => Math.abs(Math.sin((t / s + shift) * Math.PI))
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (v: number) => { const c = clamp(v); return c * c * (3 - 2 * c) }
/** Where in its cycle of `s` seconds, 0 to 1. */
const phase = (t: number, s: number) => (t % s) / s
/** 0 outside [a, b], 1 inside, with soft edges of width `e` (all in cycle parts). */
const between = (p: number, a: number, b: number, e = 0.06) => smooth((p - a) / e) * (1 - smooth((p - b) / e))
/** A spring let go at `s` = 0 seconds: swings and dies out. */
const boing = (s: number, amp: number) => (s < 0 ? 0 : amp * Math.exp(-s * 5) * Math.sin(s * 22))
const breathe = (t: number, amp = 0.018) => amp * wave(t, 2.8)

// ---------- thinking ----------
const chinTap: Move = t => ({ squash: breathe(t), roll: 0.15 + 0.03 * wave(t, 3), nod: -0.06, lookX: 0.5 + 0.4 * wave(t, 4), lookY: 0.8, dots: 1, rx: 0.2, ry: 0.0 + 0.07 * hop(t, 0.5), rz: 0.66 })
/** The head turns all the way round, like an owl's. */
const owl: Move = (t) => {
  const p = phase(t, 4.6)
  return { squash: breathe(t), dots: 1, yaw: p < 0.36 ? 0.3 * wave(p, 0.36) : p < 0.8 ? Math.PI * 2 * smooth((p - 0.36) / 0.42) : 0, pop: 0.12 * between(p, 0.32, 0.74, 0.08), lookX: p < 0.36 ? wave(p, 0.36) : 0, lookY: 0.4, lx: -0.62, ly: -0.6, lz: 0.3, rx: 0.62, ry: -0.6, rz: 0.3 }
}
/** Scratches its head, has an idea, and it was nothing. */
const idea: Move = (t) => {
  const p = phase(t, 5)
  const up = between(p, 0.46, 0.76, 0.04)
  const nah = between(p, 0.8, 0.92, 0.05)
  return {
    squash: breathe(t) + 0.05 * up, dots: 1 - up, bulb: up, pop: 0.13 * up + boing((p - 0.46) * 5, 0.1), eye: up > 0.4 ? 'wide' : nah > 0.5 ? 'line' : 'dot', roll: 0.14 * (1 - up) - 0.3 * nah, nod: 0.18 * nah,
    lookX: -0.4, lookY: 0.7, rx: 0.56 + 0.26 * up + 0.06 * wave(t, 0.3) * (1 - up) * (1 - nah), ry: 0.6 - 0.1 * up - 1.1 * nah, rz: 0.24
  }
}

/** Walks up and down with a hand on its chin. */
const pacing: Move = (t) => {
  const s = wave(t, 5)
  const way = Math.tanh(4 * Math.cos(t / 5 * Math.PI * 2))
  return { x: 0.18 * s, y: 0.04 * hop(t, 0.5), turn: 0.6 * way, tilt: 0.04 * wave(t, 1), nod: 0.12, dots: 1, lookX: 0.5 * way, lookY: -0.3, rx: 0.2, ry: 0.02, rz: 0.66, lx: -0.5, ly: -0.62, lz: 0.3 }
}
/** Thinks so hard that it steams, until the lid pops. */
const overheat: Move = (t) => {
  const p = phase(t, 5)
  const heat = smooth(p / 0.6) * (1 - smooth((p - 0.64) / 0.06))
  const s = heat * Math.sin(t * 60)
  return { x: 0.014 * s, squash: breathe(t) - 0.1 * heat, roll: 0.03 * s, pop: -0.05 * heat + 0.2 * between(p, 0.65, 0.78, 0.03) + boing((p - 0.8) * 5, 0.08), eye: heat > 0.35 ? 'squint' : p > 0.64 && p < 0.86 ? 'wide' : 'dot', lookY: 0.5, dots: 1 - heat, smoke: between(p, 0.3, 0.9), lx: -0.62 + 0.14 * heat, ly: -0.5 + 0.72 * heat, lz: 0.3 + 0.1 * heat, rx: 0.62 - 0.14 * heat, ry: -0.5 + 0.72 * heat, rz: 0.3 + 0.1 * heat }
}

// ---------- running ----------
const typing: Move = t => ({
  y: 0.02 * hop(t, 0.16), squash: 0.02 * wave(t, 0.32), nod: 0.14, roll: 0.05 * wave(t, 0.64), keys: 1, lookY: -0.7, lookX: 0.7 * wave(t, 1.6),
  lx: -0.3 + 0.08 * wave(t, 1.1), ly: -0.5 + 0.2 * hop(t, 0.22), lz: 0.72, rx: 0.3 + 0.08 * wave(t, 1.4), ry: -0.5 + 0.2 * hop(t, 0.22, 0.5), rz: 0.72
})
const hammering: Move = (t) => {
  const p = phase(t, 1)
  const up = smooth(p / 0.45) * (1 - smooth((p - 0.56) / 0.1))
  const hit = between(p, 0.63, 0.78, 0.05)
  return {
    squash: 0.05 * up - 0.12 * hit, tilt: -0.08 * up + 0.05 * hit, pop: 0.08 * hit, roll: -0.08 * up, eye: hit > 0.3 ? 'squint' : 'dot', lookY: -0.7 + 1.2 * up, lookX: 0.3, hammer: 1, spark: hit,
    rx: 0.62 + 0.14 * up, ry: -0.46 + 0.62 * up, rz: 0.6 - 0.2 * up, grip: 1.3 - 1.75 * up, lx: -0.5, ly: -0.62, lz: 0.5
  }
}
/** Running, literally. */
const sprint: Move = (t) => {
  const q = wave(t, 0.5)
  return { y: 0.07 * hop(t, 0.25), squash: 0.05 * wave(t, 0.25), turn: 0.5, lean: 0.12, tilt: 0.05 * q, nod: 0.03 * q, wind: 1, lookX: 0.5, lx: -0.72, ly: -0.36 + 0.24 * q, lz: 0.2 + 0.5 * q, rx: 0.72, ry: -0.36 - 0.24 * q, rz: 0.2 - 0.5 * q }
}

const juggle: Move = t => ({ squash: 0.02 * wave(t, 0.75), y: 0.02 * hop(t, 0.75), juggle: 1, nod: -0.1, lookX: 0.8 * wave(t, 0.75), lookY: 0.8, roll: 0.06 * wave(t, 0.75), lx: -0.42, ly: -0.42 + 0.1 * wave(t, 0.75), lz: 0.68, rx: 0.42, ry: -0.42 - 0.1 * wave(t, 0.75), rz: 0.68 })
/** Lifts a barbell with all its might; it wins in the end. */
const lift: Move = (t) => {
  const p = phase(t, 4)
  const up = smooth((p - 0.1) / 0.36) * (1 - smooth((p - 0.8) / 0.07))
  const hard = between(p, 0.1, 0.8, 0.05)
  const s = hard * Math.sin(t * 55)
  return { x: 0.01 * s, squash: breathe(t) - 0.09 * between(p, 0.08, 0.4) + 0.05 * between(p, 0.5, 0.8) + boing((p - 0.86) * 4, -0.14), barbell: 1, eye: p > 0.5 && p < 0.8 ? 'happy' : hard > 0.4 ? 'squint' : 'dot', lookY: -0.7, roll: 0.03 * s, lx: -0.5, ly: -0.72 + 0.6 * up + 0.02 * s, lz: 0.6, rx: 0.5, ry: -0.72 + 0.6 * up - 0.02 * s, rz: 0.6 }
}

/** Charges up, then its hair turns to gold; a step back, or the circle cuts the hair off. */
const powerUp: Move = (t) => {
  const p = phase(t, 6)
  const charge = between(p, 0.04, 0.24, 0.08)
  const on = between(p, 0.27, 0.88, 0.03)
  const s = Math.max(charge, on * 0.6) * Math.sin(t * 60)
  return { x: 0.014 * s, y: -0.2 * on + 0.03 * on * wave(t, 1.2), z: -1.1 * on, squash: -0.14 * charge + 0.04 * on + boing((p - 0.28) * 6, 0.18), nod: 0.14 * charge - 0.06 * on, aura: on, hair: on, eye: p > 0.05 && p < 0.9 ? 'angry' : 'dot', lx: -0.74 - 0.08 * on, ly: -0.6 + 0.16 * charge + 0.12 * on, lz: 0.5, rx: 0.74 + 0.08 * on, ry: -0.6 + 0.16 * charge + 0.12 * on, rz: 0.5 }
}
/** Hits the keys so hard that they fly off. */
const madTyping: Move = t => ({ keys: 1, caps: 1, smoke: 1, eye: 'angry', x: 0.012 * Math.sin(t * 57), y: 0.03 * hop(t, 0.14), nod: 0.18 + 0.05 * wave(t, 0.28), roll: 0.09 * wave(t, 0.56), squash: 0.03 * wave(t, 0.14), lx: -0.32 + 0.1 * wave(t, 0.7), ly: -0.42 + 0.34 * hop(t, 0.2), lz: 0.72, rx: 0.32 + 0.1 * wave(t, 0.9), ry: -0.42 + 0.34 * hop(t, 0.2, 0.5), rz: 0.72 })
/** Saws a plank; the whole body goes along. */
const sawing: Move = (t) => {
  const s = wave(t, 0.7)
  return { saw: 1, x: 0.03 * s, tilt: 0.04 * s, roll: 0.06 - 0.05 * s, nod: 0.16, squash: 0.02 * wave(t, 0.35), eye: 'squint', rx: 0.6 + 0.14 * s, ry: -0.5 + 0.06 * s, rz: 0.72, grip: 0, lx: -0.36, ly: -0.68, lz: 0.62 }
}
/** The nail will go in. Now. */
const smash: Move = (t) => {
  const p = phase(t, 0.46)
  const up = smooth(p / 0.45) * (1 - smooth((p - 0.55) / 0.25))
  const hit = between(p, 0.74, 0.88, 0.1)
  return { hammer: 1, spark: hit, smoke: 1, eye: 'angry', squash: 0.04 * up - 0.1 * hit, tilt: -0.05 * up + 0.04 * hit, nod: 0.12, roll: 0.05 * wave(t, 0.92), lx: -0.5, ly: -0.62, lz: 0.5, rx: 0.62 + 0.12 * up, ry: -0.46 + 0.56 * up, rz: 0.6 - 0.18 * up, grip: 1.3 - 1.65 * up }
}

// ---------- waiting ----------
const crossed: Move = t => ({ y: 0.025 * hop(t, 0.5), squash: breathe(t), glass: 1, roll: 0.07 * wave(t, 4), lookX: 1.1 * smooth(wave(t, 3.4) * 2 + 0.5) * 2 - 1.1, open: 0.75, lx: 0.16, ly: -0.46, lz: 0.66, rx: -0.16, ry: -0.36 + 0.05 * hop(t, 0.5), rz: 0.72 })
/** The head slides off the arm that holds it up. */
const bored: Move = (t) => {
  const p = phase(t, 6)
  const d = smooth(p / 0.76) * (1 - smooth((p - 0.78) / 0.03))
  const awake = between(p, 0.79, 0.95, 0.02)
  return { squash: breathe(t) - 0.06 * d, roll: 0.42 * d, nod: 0.1 * d, open: 1 - 0.75 * d, pop: 0.16 * awake + boing((p - 0.79) * 6, 0.1), eye: awake > 0.3 ? 'wide' : 'dot', lookX: 0.2, lookY: -0.2, rx: 0.56 - 0.05 * d, ry: 0.12 - 0.12 * d - 0.6 * awake, rz: 0.42 }
}
const yoyo: Move = (t) => {
  const d = hop(t, 1.1)
  return { squash: breathe(t), yoyo: 1, string: 0.1 + 0.5 * d, roll: 0.08, yaw: 0.22, nod: 0.02 + 0.14 * d, lookX: 0.8, lookY: 0.2 - 1.2 * d, rx: 0.66, ry: -0.02 + 0.14 * (1 - d), rz: 0.62 }
}

/** Coffee break: a sip, and a happy sigh. */
const sip: Move = (t) => {
  const p = phase(t, 5)
  const d = between(p, 0.3, 0.62, 0.1)
  return { squash: breathe(t) + 0.05 * between(p, 0.72, 0.9), mug: 1, eye: d > 0.6 || p > 0.72 ? 'happy' : 'dot', lookX: 0.4, lookY: -0.5, nod: -0.16 * d, roll: -0.05 * d, rx: 0.5 - 0.42 * d, ry: -0.42 + 0.34 * d, rz: 0.6 + 0.2 * d, grip: 0.45 * d, lx: -0.62, ly: -0.6, lz: 0.3 }
}
/** Rocks on its heels and whistles, looking elsewhere. */
const whistle: Move = t => ({ notes: 1, tilt: 0.09 * wave(t, 1.8), y: 0.03 * hop(t, 0.9), roll: 0.14 * wave(t, 1.8, 0.1), nod: -0.12, lookX: 0.9 * wave(t, 5.4), lookY: 0.8, squash: breathe(t), lx: -0.56, ly: -0.66, lz: -0.3, rx: 0.56, ry: -0.66, rz: -0.3 })

// ---------- needs approval ----------
/** "Me! Me!": the arm stretches, the other one holds it up. */
const pickMe: Move = (t) => {
  const h = hop(t, 0.45)
  return { y: 0.05 * h, squash: 0.06 * h - 0.04, tilt: -0.05, roll: -0.08 + 0.05 * wave(t, 0.9), bang: 1, open: 1.1, lookY: 0.2, rx: 0.86 + 0.07 * wave(t, 0.45), ry: 0.5 + 0.26 * h, rz: 0.14, lx: 0.34, ly: -0.2, lz: 0.62 }
}
const flail: Move = (t) => {
  const h = hop(t, 0.6)
  return { y: 0.09 * h, squash: 0.13 * h - 0.1, bang: 1, eye: 'squint', roll: 0.1 * wave(t, 0.6), lx: -0.96, ly: 0.14 + 0.36 * wave(t, 0.36), lz: 0.2, rx: 0.96, ry: 0.14 + 0.36 * wave(t, 0.36, 0.5), rz: 0.2 }
}
/** Comes up to the glass, stares, knocks. */
const knock: Move = (t) => {
  const p = phase(t, 5)
  const near = between(p, 0.1, 0.86, 0.1)
  const k = near * hop(p, 0.05) * (between(p, 0.3, 0.45, 0.02) + between(p, 0.6, 0.75, 0.02))
  return { z: 1.35 * near, y: -0.14 * near, squash: breathe(t), bang: 1 - near, eye: near > 0.6 ? 'wide' : 'dot', roll: 0.16 * wave(p, 0.8) * near, lookX: 0.5 * wave(p, 0.4) * near, rx: 0.62, ry: -0.6 + 0.62 * near, rz: 0.2 + 0.34 * near + 0.22 * k, lx: -0.62, ly: -0.6 + 0.4 * near, lz: 0.2 + 0.4 * near }
}

const flagWave: Move = (t) => {
  const s = wave(t, 0.9)
  return { flag: 1, bang: 1, y: 0.04 * hop(t, 0.45), squash: 0.03 * wave(t, 0.45), tilt: 0.05 * s, roll: 0.08 * s, open: 1.1, rx: 0.72 + 0.06 * s, ry: -0.2 + 0.08 * hop(t, 0.45), rz: 0.4, grip: 0.12 - 0.3 * s, lx: -0.6, ly: -0.5, lz: 0.4 }
}
/** Please, please: hands together, eyes as big as they go. */
const plead: Move = t => ({ bang: 1, big: 1.24 + 0.04 * wave(t, 0.8), nod: 0.1, lookY: 0.7, roll: 0.16 * wave(t, 2.6), squash: -0.05 + 0.02 * wave(t, 0.4), droop: 0.4, lx: -0.12, ly: -0.24 + 0.05 * hop(t, 0.4), lz: 0.78, rx: 0.12, ry: -0.24 + 0.05 * hop(t, 0.4), rz: 0.78 })

// ---------- your turn ----------
const hello: Move = t => ({ squash: breathe(t, 0.03), tilt: 0.05 * wave(t, 1.4), roll: 0.12 * wave(t, 1.4), eye: 'happy', hi: 1, rx: 0.9 + 0.12 * wave(t, 0.5), ry: 0.4 + 0.08 * hop(t, 0.5), rz: 0.2 })
const tada: Move = (t) => {
  const p = phase(t, 3.4)
  const down = between(p, 0.04, 0.2, 0.08)
  const up = between(p, 0.27, 0.86, 0.05)
  return { squash: -0.2 * down + 0.05 * up + boing((p - 0.28) * 3.4, 0.16), y: 0.08 * up, pop: 0.06 * up, eye: down > 0.5 ? 'squint' : 'happy', confetti: up, lx: -0.6 - 0.34 * up, ly: -0.6 + 0.98 * up, lz: 0.4 - 0.2 * up, rx: 0.6 + 0.34 * up, ry: -0.6 + 0.98 * up, rz: 0.4 - 0.2 * up }
}
/** The floss: both arms to one side, hips to the other. */
const floss: Move = (t) => {
  const s = Math.tanh(2.4 * wave(t, 0.9)) / Math.tanh(2.4)
  const front = 0.5 * Math.sign(wave(t, 1.8)) * smooth(Math.abs(wave(t, 1.8)) * 3)
  return { x: -0.1 * s, tilt: -0.12 * s, roll: 0.16 * s, y: 0.03 * hop(t, 0.45), eye: 'happy', lx: -0.5 + 0.46 * s, ly: -0.55, lz: 0.32 + 0.4 * front, rx: 0.5 + 0.46 * s, ry: -0.55, rz: 0.32 - 0.4 * front }
}

/** A present for you. */
const present: Move = (t) => {
  const p = phase(t, 4.6)
  const open = between(p, 0.4, 0.88, 0.05)
  return { gift: 1, lid: open, eye: 'happy', squash: breathe(t) - 0.08 * between(p, 0.28, 0.38, 0.04) + boing((p - 0.4) * 4.6, 0.12), roll: 0.12 * wave(t, 2.3), y: 0.03 * hop(t, 0.58), lx: -0.4, ly: -0.6, lz: 0.62, rx: 0.4, ry: -0.6, rz: 0.62 }
}
/** Blows a kiss. */
const kisses: Move = (t) => {
  const d = between(phase(t, 2.4), 0.08, 0.4, 0.1)
  return { hearts: 1, eye: 'happy', squash: breathe(t, 0.03), tilt: 0.05 * wave(t, 2.4), roll: 0.1 + 0.1 * d, nod: 0.08 * d, rx: 0.74 - 0.6 * d, ry: 0.0 - 0.04 * d, rz: 0.5 + 0.3 * d, lx: -0.64, ly: -0.5, lz: 0.3 }
}

// ---------- done ----------
const cheer: Move = (t) => {
  const h = hop(t, 0.8)
  return { y: 0.08 * h, squash: 0.15 * h - 0.11, eye: 'happy', check: 1, roll: 0.1 * wave(t, 1.6), lx: -0.9, ly: 0.02 + 0.46 * h, lz: 0.2, rx: 0.9, ry: 0.02 + 0.46 * h, rz: 0.2 }
}
const dab: Move = (t) => {
  const d = between(phase(t, 2.8), 0.14, 0.72, 0.07)
  return { squash: breathe(t) - 0.05 * d, tilt: -0.1 * d, roll: 0.42 * d, nod: 0.2 * d, eye: 'happy', check: 1, lx: -0.74 - 0.2 * d, ly: -0.72 + 1.2 * d, lz: 0.08, rx: 0.74 - 0.62 * d, ry: -0.72 + 1.0 * d, rz: 0.08 + 0.74 * d }
}
/** A jump with a full turn, then a rest. */
const twirl: Move = (t) => {
  const p = phase(t, 3)
  const j = p < 0.4 ? Math.sin(p / 0.4 * Math.PI) : 0
  return { y: 0.1 * j, squash: 0.04 * j + boing((p - 0.4) * 3, -0.16) + breathe(t), turn: p < 0.42 ? Math.PI * 2 * smooth(p / 0.4) : 0, eye: 'happy', check: 1, confetti: between(p, 0.3, 0.8, 0.08), lx: -0.84, ly: -0.5 + 0.7 * j, lz: 0.2, rx: 0.84, ry: -0.5 + 0.7 * j, rz: 0.2 }
}

/** Takes a bow. */
const bow: Move = (t) => {
  const d = between(phase(t, 3.2), 0.16, 0.6, 0.12)
  return { lean: 0.34 * d, nod: 0.36 * d, squash: breathe(t) - 0.08 * d, eye: 'happy', check: 1 - d, confetti: 1, lx: -0.8 - 0.14 * d, ly: -0.5 + 0.4 * d, lz: 0.2, rx: 0.74 - 0.56 * d, ry: -0.6 + 0.2 * d, rz: 0.2 + 0.5 * d }
}

// ---------- failed ----------
const woozy: Move = t => ({ x: 0.07 * wave(t, 2.2), tilt: 0.1 * wave(t, 2.2), nod: 0.08 + 0.1 * wave(t, 2.2, 0.25), roll: 0.22 * wave(t, 2.2, 0.1), eye: 'x', smoke: 1, droop: 0.4, lx: -0.8, ly: -0.6 + 0.1 * wave(t, 2.2), rx: 0.8, ry: -0.6 - 0.1 * wave(t, 2.2) })
/** The head came off its spring. */
const sprung: Move = t => ({ squash: 0.03 * wave(t, 0.7), pop: 0.2 + 0.06 * wave(t, 0.7), roll: 0.42 * wave(t, 1.4), nod: 0.1, eye: 'x', smoke: 1, lx: -0.84, ly: -0.42 + 0.06 * wave(t, 0.7), lz: 0.2, rx: 0.84, ry: -0.42 - 0.06 * wave(t, 0.7), rz: 0.2 })
/** Both arms over the face; peeks out once. */
const facepalm: Move = (t) => {
  const peek = between(phase(t, 4.4), 0.62, 0.84, 0.05)
  return { squash: breathe(t) - 0.05, nod: 0.2 - 0.16 * peek, yaw: 0.24 * wave(t, 1.1) * (1 - peek), eye: peek > 0.5 ? 'peek' : 'x', smoke: 1, droop: 0.5, lx: -0.2, ly: 0.24 - 0.36 * peek, lz: 0.84, rx: 0.2, ry: 0.24, rz: 0.88 }
}

const dizzy: Move = t => ({ stars: 1, eye: 'spin', x: 0.05 * wave(t, 1.8), tilt: 0.08 * wave(t, 1.8, 0.25), roll: 0.24 * wave(t, 1.8), nod: 0.1 * wave(t, 1.8, 0.25), droop: 0.3, lx: -0.84, ly: -0.36 + 0.1 * wave(t, 1.8), lz: 0.2, rx: 0.84, ry: -0.36 - 0.1 * wave(t, 1.8), rz: 0.2 })
/** Loses its air, then pumps itself up again. */
const deflate: Move = (t) => {
  const p = phase(t, 5.2)
  const d = smooth(p / 0.42) * (1 - (smooth((p - 0.56) / 0.06) + smooth((p - 0.68) / 0.06) + smooth((p - 0.8) / 0.06)) / 3)
  return { squash: -0.34 * d + 0.03 * wave(t, 0.3) * between(p, 0.04, 0.4), pop: -0.12 * d, roll: 0.2 * d, eye: 'x', smoke: 1 - 0.4 * d, droop: d, lx: -0.74 - 0.14 * d, ly: -0.7, rx: 0.74 + 0.14 * d, ry: -0.7 }
}

// ---------- unresponsive ----------
/** Stopped in the middle of a wave; its eyes are loading. */
const loading: Move = t => ({ squash: 0.004 * wave(t, 3), roll: 0.12, eye: 'spin', ask: 1, rx: 0.88, ry: 0.36, rz: 0.2 })
const glitch: Move = (t) => {
  const p = phase(t, 2.6)
  const jerk = between(p, 0.5, 0.54, 0.02) - between(p, 0.6, 0.64, 0.02) + between(p, 0.7, 0.72, 0.02)
  return { x: 0.06 * jerk, roll: 0.1 + 0.26 * jerk, pop: 0.08 * Math.abs(jerk), eye: 'line', glow: 0.9 - 0.7 * Math.abs(jerk), ask: 1, lx: -0.8, ly: -0.56 + 0.2 * jerk, rx: 0.7, ry: -0.4, rz: 0.4 }
}
/** Tips over like a statue, notices just in time. */
const statue: Move = (t) => {
  const p = phase(t, 5)
  const d = smooth(p / 0.66) ** 2 * (1 - smooth((p - 0.7) / 0.06))
  const awake = between(p, 0.7, 0.92, 0.03)
  return { tilt: 0.46 * d + boing((p - 0.74) * 5, -0.14), eye: awake > 0.4 ? 'wide' : 'line', ask: 1, lx: -0.74 - 0.2 * awake, ly: -0.72 + 0.8 * awake, rx: 0.74 + 0.2 * awake, ry: -0.72 + 0.8 * awake }
}

/** Still for so long that a spider moves in. */
const spider: Move = t => ({ spider: 1, drop: 0.62 + 0.34 * wave(t, 5.6, -0.2), eye: 'line', ask: 1, roll: -0.08, squash: 0.004 * wave(t, 3), lx: -0.78, ly: -0.5, lz: 0.2, rx: 0.6, ry: -0.6, rz: 0.4 })
/** Taps its own head: the picture comes back for a moment. */
const tapHead: Move = (t) => {
  const p = phase(t, 4)
  const k = between(p, 0.1, 0.5, 0.05) * hop(p, 0.13)
  const on = between(p, 0.54, 0.78, 0.03)
  return { ask: 1, eye: on > 0.5 ? 'dot' : 'line', glow: 0.45 + 0.55 * on, lookX: wave(p, 0.12) * on, roll: 0.1 - 0.12 * k, squash: -0.03 * k, rx: 0.74 - 0.1 * k, ry: 0.36 + 0.1 * k, rz: 0.24, lx: -0.74, ly: -0.7 }
}

// ---------- idle ----------
/** Asleep, with a bubble that grows and shrinks as it snores. */
const snore: Move = t => ({ squash: 0.045 * wave(t, 3.6), nod: 0.14, roll: 0.16, pop: -0.03, eye: 'line', zzz: 1, bubble: 1, blow: 0.55 + 0.45 * wave(t, 3.6), droop: 0.5, lx: -0.3, ly: -0.6, lz: 0.6, rx: 0.3, ry: -0.6, rz: 0.6 })
const nodOff: Move = (t) => {
  const p = phase(t, 5.4)
  const d = smooth(p / 0.68) * (1 - smooth((p - 0.7) / 0.03))
  const awake = between(p, 0.71, 0.9, 0.02)
  return { squash: breathe(t) - 0.05 * d, nod: 0.36 * d, open: 1 - 0.9 * d, droop: 0.7 * d, pop: 0.16 * awake + boing((p - 0.71) * 5.4, 0.12), eye: awake > 0.3 ? 'wide' : 'dot', lookX: 0.8 * wave(p, 0.12) * awake }
}
/** A butterfly goes round its head. */
const butterfly: Move = (t) => {
  const x = 0.78 * wave(t, 4.4)
  const y = 0.72 + 0.2 * wave(t, 2.2, 0.2)
  return { squash: breathe(t), bug: 1, bugX: x, bugY: y, lookX: 1.1 * x, lookY: 0.7, yaw: 0.3 * x, roll: 0.14 * x, nod: -0.1, rx: 0.74, ry: -0.6 }
}

/** A balloon lifts it off the floor a little. */
const balloon: Move = t => ({ balloon: 1, y: 0.07 + 0.07 * wave(t, 3.4), x: -0.08 + 0.05 * wave(t, 4.6), tilt: 0.07 * wave(t, 4.6, 0.2), squash: 0.04 + 0.02 * wave(t, 3.4), eye: 'happy', roll: 0.1, lookY: 0.7, rx: 0.8, ry: -0.18, rz: 0.4, lx: -0.8, ly: -0.5 + 0.06 * wave(t, 1.7), lz: 0.1 })
/** A long stretch, then it sinks back. */
const stretch: Move = (t) => {
  const p = phase(t, 5)
  const d = between(p, 0.14, 0.56, 0.14)
  return { squash: breathe(t) + 0.15 * d - 0.05 * between(p, 0.68, 0.9), pop: 0.05 * d, eye: d > 0.35 ? 'squint' : p > 0.66 && p < 0.92 ? 'line' : 'dot', tilt: 0.09 * d * wave(t, 1.6), nod: -0.12 * d, open: 0.7, lx: -0.74 - 0.12 * d, ly: -0.72 + 1.2 * d, lz: 0.08, rx: 0.74 + 0.12 * d, ry: -0.72 + 1.2 * d, rz: 0.08 }
}

// ---------- ended ----------
const slump: Move = t => ({ squash: -0.05 + 0.006 * wave(t, 5), nod: 0.2, roll: 0.2 + 0.02 * wave(t, 5), pop: -0.05, eye: 'line', glow: 0.35, droop: 1, lx: -0.7, ly: -0.8, rx: 0.7, ry: -0.8 })
/** Head hangs from the spring and swings. */
const pendulum: Move = t => ({ squash: -0.03, pop: 0.12, roll: 0.36 * wave(t, 4.6), nod: 0.14, eye: 'line', glow: 0.35, droop: 0.8, lx: -0.7, ly: -0.8, rx: 0.7, ry: -0.8 })
/** Pulled into its body like a turtle; looks out now and then. */
const turtle: Move = (t) => {
  const peek = between(phase(t, 6), 0.55, 0.8, 0.05)
  return { pop: -0.36 + 0.2 * peek, eye: peek > 0.5 ? 'peek' : 'line', glow: 0.35 + 0.35 * peek, lookX: peek * wave(t, 1.5), droop: 0.4, lx: -0.68, ly: -0.8, rx: 0.68, ry: -0.8 }
}

/** Its little ghost comes out for some air. */
const ghost: Move = t => ({ ghost: 1, rise: 0.55 + 0.45 * wave(t, 5, -0.2), squash: -0.06, nod: 0.18, roll: -0.2, pop: -0.05, eye: 'line', glow: 0.35, droop: 1, lx: -0.7, ly: -0.8, rx: 0.7, ry: -0.8 })
/** Slides down out of the picture, looks over the edge. */
const sink: Move = (t) => {
  const p = phase(t, 7)
  const d = smooth(p / 0.4) * (1 - smooth((p - 0.86) / 0.12))
  const peek = between(p, 0.5, 0.76, 0.05)
  return { y: -0.72 * d + 0.14 * peek, roll: 0.16 * (1 - d), nod: 0.1 * (1 - peek), eye: peek > 0.5 ? 'dot' : 'line', glow: 0.35 + 0.35 * peek, lookX: peek * wave(t, 1.5), lookY: 0.5, droop: 0.6, lx: -0.7, ly: -0.8, rx: 0.7, ry: -0.8 }
}

// ---------- what a subagent does ----------
/** One finger, one key at a time, then a look at you. */
const peck: Move = (t) => {
  const p = phase(t, 4)
  const look = between(p, 0.72, 0.94, 0.05)
  const along = p < 0.72 ? wave(p, 0.36) : 0
  return { squash: breathe(t), keys: 1, nod: 0.2 * (1 - look), roll: 0.12 * look, lookY: -0.8 * (1 - look), lookX: 0.5 * along, rx: 0.1 + 0.26 * along, ry: -0.18 - 0.3 * hop(p, 0.09) * (1 - look), rz: 0.76, lx: -0.6, ly: -0.6, lz: 0.4 }
}
/** Plays the keyboard like a pianist. */
const pianist: Move = (t) => {
  const s = wave(t, 1.8)
  return { tilt: 0.1 * s, squash: 0.03 * wave(t, 0.9), roll: -0.2 * s, nod: -0.08, eye: 'happy', keys: 1, lx: -0.34 + 0.2 * s, ly: -0.4 + 0.16 * hop(t, 0.45), lz: 0.72, rx: 0.34 + 0.2 * s, ry: -0.4 + 0.16 * hop(t, 0.45, 0.5), rz: 0.72 }
}
/** A pneumatic drill shakes all of it. */
const drilling: Move = (t) => {
  const on = between(phase(t, 3), 0.08, 0.8, 0.05)
  const s = on * Math.sin(t * 71)
  return { x: 0.02 * s, y: 0.025 * on * Math.sin(t * 53), squash: 0.025 * s, roll: 0.07 * on * Math.sin(t * 61), pop: 0.05 * on * Math.sin(t * 47), eye: on > 0.4 ? 'squint' : 'dot', lookY: -0.8, drill: 1, spark: on, lx: -0.2, ly: -0.34, lz: 0.72, rx: 0.2, ry: -0.34, rz: 0.72 }
}
/** Swings the hammer too far back. */
const bonk: Move = (t) => {
  const p = phase(t, 2.6)
  const up = smooth(p / 0.3) * (1 - smooth((p - 0.9) / 0.1))
  const hit = smooth((p - 0.38) / 0.05) * (1 - smooth((p - 0.52) / 0.12))
  return { squash: breathe(t) - 0.1 * hit, pop: -0.12 * hit + boing((p - 0.5) * 2.6, 0.12), hammer: 1, eye: p > 0.42 && p < 0.86 ? (p < 0.56 ? 'squint' : 'spin') : 'dot', lookY: 0.4 * up, lookX: 0.6 * up, roll: -0.1 * hit, rx: 0.74 + 0.08 * up, ry: -0.46 + 0.72 * up, rz: 0.5 - 0.3 * up, grip: 0.9 * hit - 0.35 * up * (1 - hit) }
}
/** The eye is huge behind the glass. */
const magnify: Move = t => ({ squash: breathe(t), x: 0.05 * wave(t, 3.6), turn: 0.16 * wave(t, 3.6), yaw: 0.16 * wave(t, 3.6), lens: 1, big: 1.28, lookX: 0.8 * wave(t, 1.8), lookY: 0.2 * wave(t, 2.6), rx: 0.64, ry: -0.03, rz: 0.72, grip: 0.62 })
/** The neck goes up like a periscope and looks round. */
const periscope: Move = (t) => {
  const p = phase(t, 5)
  const up = between(p, 0.08, 0.84, 0.08)
  return { y: -0.28 * up, pop: 0.42 * up + boing((p - 0.92) * 5, -0.08), yaw: 0.85 * wave(p, 0.5, -0.36) * between(p, 0.18, 0.76, 0.08), lookX: 0.8 * wave(p, 0.5, -0.36) * up, open: 1 - 0.2 * up }
}
/** Ducks out of the picture, comes up on the other side. */
const hideAndSeek: Move = (t) => {
  const p = phase(t, 6)
  const gone = between(p, 0.26, 0.38, 0.06) + between(p, 0.76, 0.88, 0.06)
  const side = smooth((p - 0.33) / 0.05) - smooth((p - 0.83) / 0.05)
  return { x: 0.36 - 0.72 * side, y: -1.5 * gone, tilt: 0.2 - 0.4 * side, squash: 0.06 * gone, eye: 'dot', open: 1.1, lookX: (0.9 * side - 0.45) * 1.6 + 0.3 * wave(t, 1), lx: -0.6, ly: -0.5, lz: 0.5, rx: 0.6, ry: -0.5, rz: 0.5 }
}
const writing: Move = t => ({ squash: breathe(t), nod: 0.16, roll: -0.08 + 0.03 * wave(t, 0.36), lookY: -0.8, lookX: -0.2 + 0.4 * wave(t, 1.2), board: 1, lx: -0.44, ly: -0.52, lz: 0.6, rx: 0.2 + 0.1 * wave(t, 1.2), ry: -0.34 + 0.05 * wave(t, 0.3), rz: 0.94 })
/** Turns the plan upside down to see if that helps. */
const upsideDown: Move = (t) => {
  const p = phase(t, 5)
  const f = smooth((p - 0.3) / 0.12) - smooth((p - 0.82) / 0.12)
  return { squash: breathe(t), nod: 0.1, ask: between(p, 0.46, 0.8), roll: 0.3 * f - 0.08, lookY: -0.7, lookX: 0.3 * wave(t, 1.6), board: 1, flip: f, lx: -0.44, ly: -0.52, lz: 0.6, rx: 0.36, ry: -0.52, rz: 0.6 }
}

/** Types to the music. */
const groove: Move = t => ({ keys: 1, notes: 1, eye: 'happy', nod: 0.16 * wave(t, 0.6), roll: 0.16 * wave(t, 1.2), y: 0.03 * hop(t, 0.6), squash: 0.03 * wave(t, 0.6), lx: -0.32, ly: -0.48 + 0.16 * hop(t, 0.3), lz: 0.72, rx: 0.32, ry: -0.48 + 0.16 * hop(t, 0.3, 0.5), rz: 0.72 })
/** Types until the keyboard smokes, then shakes its hot hands. */
const flurry: Move = (t) => {
  const p = phase(t, 4.6)
  const go = 1 - between(p, 0.62, 0.95, 0.04)
  const h = 1 - go
  return { keys: 1, smoke: between(p, 0.3, 0.9), eye: h > 0.5 ? 'wide' : 'squint', nod: 0.16 * go, x: 0.012 * go * Math.sin(t * 50), pop: 0.06 * h, lx: -0.3 - 0.36 * h, ly: -0.5 + 0.2 * go * hop(t, 0.13) + h * (0.36 + 0.12 * wave(t, 0.24)), lz: 0.72 - 0.2 * h, rx: 0.3 + 0.36 * h, ry: -0.5 + 0.2 * go * hop(t, 0.13, 0.5) + h * (0.36 + 0.12 * wave(t, 0.24, 0.5)), rz: 0.72 - 0.2 * h }
}
/** Land ho: looks round with a telescope. */
const spyglass: Move = (t) => {
  const s = Math.tanh(1.6 * wave(t, 4.8))
  return { scope: 1, squash: breathe(t), yaw: 0.2 + 0.5 * s, turn: 0.1 * s, eye: 'peek', roll: 0.05 * s, rx: 0.42 + 0.3 * s, ry: 0.12, rz: 0.84 - 0.1 * s, lx: -0.62, ly: -0.6, lz: 0.3 }
}
/** Follows a trail with its nose, and finds something. */
const sniff: Move = (t) => {
  const p = phase(t, 5)
  const go = between(p, 0.02, 0.62, 0.06)
  const found = between(p, 0.68, 0.92, 0.05)
  return { x: 0.26 * wave(p, 0.6) * go, lean: 0.16 * go, nod: 0.3 * go + 0.05 * go * wave(t, 0.26), turn: 0.4 * go * wave(p, 0.6, 0.25), roll: 0.12 * wave(p, 0.6) * go, y: 0.05 * found, pop: 0.1 * found, bulb: found, eye: found > 0.5 ? 'wide' : 'dot', lookY: -0.7 * go, lx: -0.7, ly: -0.5, lz: -0.1, rx: 0.7 + 0.1 * found, ry: -0.5 + 0.86 * found, rz: 0.1 }
}

/** Ticks off a line, and is proud of it. */
const tick: Move = (t) => {
  const p = phase(t, 3.6)
  const go = between(p, 0.08, 0.42, 0.06)
  const proud = between(p, 0.5, 0.92, 0.05)
  return { board: 1, check: proud, squash: breathe(t) + boing((p - 0.5) * 3.6, 0.12), nod: 0.16 * (1 - proud), eye: proud > 0.5 ? 'happy' : 'dot', lookY: -0.8, roll: 0.12 * proud, lx: -0.44, ly: -0.52, lz: 0.6, rx: 0.34 + 0.2 * go * wave(p, 0.34), ry: -0.42 + 0.14 * go * hop(p, 0.17), rz: 0.94 }
}
/** Explains the plan with a raised finger. */
const lecture: Move = t => ({ board: 1, eye: wave(t, 3) > 0.2 ? 'happy' : 'dot', squash: breathe(t), nod: 0.07 * wave(t, 0.7), yaw: 0.3 * wave(t, 4.2), roll: 0.08 * wave(t, 2.1), lx: -0.44, ly: -0.52, lz: 0.6, rx: 0.74, ry: 0.16 + 0.1 * hop(t, 0.7), rz: 0.42 })

/** Beams from its eyes look everything over. */
const scan: Move = t => ({ beam: 1, squash: breathe(t), nod: 0.04, yaw: 0.3 * wave(t, 3.2), lookX: 0.4 * wave(t, 3.2), lookY: -0.4, eye: 'dot', lx: -0.74, ly: -0.6, lz: 0.2, rx: 0.74, ry: -0.6, rz: 0.2 })
/** Writes the plan as if it had insulted it. */
const scribble: Move = t => ({ board: 1, smoke: 1, eye: 'angry', x: 0.01 * Math.sin(t * 50), nod: 0.18, roll: 0.07 * wave(t, 0.5), lx: -0.44, ly: -0.52, lz: 0.6, rx: 0.24 + 0.16 * wave(t, 0.24), ry: -0.36 + 0.12 * wave(t, 0.7), rz: 0.94 })

type Moves = Record<string, Move[]>
const needsApproval = [pickMe, flail, knock, flagWave, plead]
const failed = [woozy, sprung, facepalm, dizzy, deflate]
const over = [slump, pendulum, turtle, ghost, sink]
/** The main agent of a session, by session status. */
const captain: Moves = {
  thinking: [chinTap, owl, idea, pacing, overheat],
  running_tool: [typing, hammering, sprint, juggle, lift, powerUp, madTyping, sawing, smash],
  waiting_subagent: [crossed, bored, yoyo, sip, whistle],
  needs_approval: needsApproval,
  your_turn: [hello, tada, floss, present, kisses],
  failed,
  unresponsive: [loading, glitch, statue, spider, tapHead],
  idle: [snore, nodOff, butterfly, balloon, stretch],
  ended: over
}
/** A subagent: thinking, or what its tool does (activity() in CrewView.vue), then its other statuses. */
const bolt: Moves = {
  thinking: [chinTap, owl, idea, pacing, overheat],
  typing: [typing, peck, pianist, groove, flurry, madTyping, powerUp],
  hammering: [hammering, drilling, bonk, lift, sprint, sawing, smash, powerUp],
  searching: [magnify, periscope, hideAndSeek, spyglass, sniff, scan],
  planning: [writing, upsideDown, tick, lecture, juggle, scribble],
  needs_approval: needsApproval,
  completed: [cheer, dab, twirl, bow, kisses],
  failed,
  stopped: over
}
export const MOVES = { captain, bolt }
export type RobotKind = keyof typeof MOVES

export const movesOf = (kind: RobotKind, state: string): Move[] => MOVES[kind][state] ?? (kind === 'captain' ? captain.idle! : bolt.planning!)

export const fullPose = (m: Move, t: number): Pose => ({ ...REST, ...m(t) })
/** Between two poses, `w` 0 to 1. The eyes change shape halfway, behind a blink. */
export function blend(a: Pose, b: Pose, w: number): Pose {
  if (w >= 1) return b
  const k = smooth(w)
  const out = { ...b }
  for (const key of Object.keys(REST) as (keyof Pose)[]) if (key !== 'eye') out[key] = a[key] + (b[key] - a[key]) * k
  if (a.eye !== b.eye) {
    out.eye = k < 0.5 ? a.eye : b.eye
    out.open *= Math.abs(k - 0.5) * 2
  }
  return out
}
