// The user's own colours: what is kept, and the style sheet made from it (app/utils/colors.ts).
import assert from 'node:assert/strict'
import { anyColor, cleanColors, colorsCss } from '../app/utils/colors.ts'

assert.equal(colorsCss(cleanColors(null)), '', 'nothing chosen changes nothing')
assert(!anyColor(cleanColors({ status: { failed: {} } })))
// Only known names and #rrggbb reach the style sheet.
const bad = cleanColors({ accent: 'red;}body{display:none', button: '#FF00AA', status: { 'x}': { fill: '#ffffff' }, 'failed': { fill: 'url(//x)', ring: '#010203' } } })
assert.deepEqual(bad, { button: '#ff00aa', status: { failed: { ring: '#010203' } } })
assert(anyColor(bad))

const css = colorsCss(cleanColors({ status: { failed: { fill: '#ffc0cb' } } }))
assert(css.includes('.st-failed.st-failed{--st-fill:#ffc0cb'))
assert(css.includes('.st-rate_limited.st-rate_limited{--st-fill:#ffc0cb'), 'Rate limited follows Failed until it has its own colour')
const own = colorsCss(cleanColors({ status: { failed: { fill: '#ffc0cb' }, rate_limited: { fill: '#112233', ring: '#445566' } } }))
assert(own.includes('.st-rate_limited.st-rate_limited{--st-fill:#112233') && own.includes('--st-ring:#445566'))
assert(!own.includes('.st-thinking'))
console.log('colors: ok')
