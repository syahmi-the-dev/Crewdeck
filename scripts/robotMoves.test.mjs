// The 3D Crew robots' moves (app/lib/robotMoves.ts): every status has five or more, and none jumps.
import assert from 'node:assert/strict'
import { blend, fullPose, movesOf, MOVES, REST } from '../app/lib/robotMoves.ts'

const STATES = {
  captain: ['thinking', 'running_tool', 'waiting_subagent', 'needs_approval', 'your_turn', 'failed', 'unresponsive', 'idle', 'ended'],
  bolt: ['thinking', 'typing', 'hammering', 'searching', 'planning', 'needs_approval', 'completed', 'failed', 'stopped']
}
const keys = Object.keys(REST).filter(k => k !== 'eye')
let n = 0
for (const [kind, states] of Object.entries(STATES)) {
  assert.deepEqual(Object.keys(MOVES[kind]).sort(), [...states].sort(), `${kind}: exactly the known states`)
  for (const state of states) {
    const moves = movesOf(kind, state)
    assert.ok(moves.length >= 5 && new Set(moves).size === moves.length, `${kind} ${state} has five different moves`)
    moves.forEach((m, i) => {
      n++
      const name = `${kind} ${state} #${i}`
      let last = fullPose(m, 0)
      for (let t = 1 / 60; t < 20; t += 1 / 60) {
        const p = fullPose(m, t)
        for (const k of keys) {
          assert.ok(Number.isFinite(p[k]), `${name} ${k}`)
          // A full turn (twirl) ends where it began.
          const d = k === 'turn' || k === 'yaw' ? Math.abs(Math.sin((p[k] - last[k]) / 2)) * 2 : Math.abs(p[k] - last[k])
          assert.ok(d < (['spark', 'open'].includes(k) ? 1 : 0.45), // a flash
            `${name}: ${k} jumps by ${d.toFixed(2)} at ${t.toFixed(2)} s`)
        }
        last = p
      }
    })
  }
}
assert.equal(movesOf('captain', 'something new'), movesOf('captain', 'idle'), 'an unknown status rests')
const [a, b] = [fullPose(movesOf('captain', 'failed')[0], 1), fullPose(movesOf('captain', 'your_turn')[0], 1)]
assert.equal(blend(a, b, 1), b)
assert.equal(blend(a, b, 0.2).eye, 'x')
assert.equal(blend(a, b, 0.8).eye, 'happy')
console.log(`robotMoves: ok (${n} moves)`)
