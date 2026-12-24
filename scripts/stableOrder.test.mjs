// node scripts/stableOrder.test.mjs  (Node 22.6+ strips the TypeScript types)
import assert from 'node:assert/strict'
import { stableOrder } from '../app/utils/stableOrder.ts'

const run = (sorted, activeSet, prev) => stableOrder(sorted, x => x, x => activeSet.includes(x), prev).join('')

// Active C got newer and sorts first, but stays in its slot.
assert.equal(run(['C', 'A', 'B'], ['C'], ['A', 'B', 'C']), 'ABC')
// Quiet C is free to move to its sorted place.
assert.equal(run(['C', 'A', 'B'], [], ['A', 'B', 'C']), 'CAB')
// A newcomer takes the first free slot, never an active card's slot.
assert.equal(run(['N', 'A', 'B'], ['A'], ['A', 'B']), 'ANB')
// A card that left frees its slot; active ones keep theirs.
assert.equal(run(['B', 'C'], ['C'], ['A', 'B', 'C']), 'BC')
// First render: plain sorted order.
assert.equal(run(['B', 'A'], ['A', 'B'], []), 'BA')
console.log('stableOrder: ok')
