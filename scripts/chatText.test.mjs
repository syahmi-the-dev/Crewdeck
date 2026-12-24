// What the chat does to text: JSON laid out without changing it, and the tips' order.
import assert from 'node:assert/strict'
import { formatJson } from '../app/utils/jsonText.ts'
import { CHAT_TIPS, tipAt } from '../app/utils/chatTips.ts'

assert.equal(formatJson('{"a":1,"b":[1,2],"c":{}}'), '{\n  "a": 1,\n  "b": [1, 2],\n  "c": {}\n}')
assert.equal(formatJson('[{"id":1,"ok":true},{"id":2,"list":[{"x":null}]}]'), '[\n  { "id": 1, "ok": true },\n  {\n    "id": 2,\n    "list": [\n      { "x": null }\n    ]\n  }\n]')
// Exactly as written: long numbers, escapes, repeated keys, and brackets inside text.
assert.equal(formatJson('{"n":12345678901234567890.10,"n":1e5}'), '{\n  "n": 12345678901234567890.10,\n  "n": 1e5\n}')
assert.equal(formatJson(String.raw`{"s":"a\"}, [\u00e9 \\","t":"x: {y}"}`), '{\n  "s": "a\\"}, [\\u00e9 \\\\",\n  "t": "x: {y}"\n}')
const big = JSON.stringify({ list: Array.from({ length: 300 }, (_, i) => ({ i, name: `n${i}`, deep: [[i], { a: [] }] })) })
assert.deepEqual(JSON.parse(formatJson(big)), JSON.parse(big)); assert.equal(formatJson(formatJson(big)), formatJson(big))
for (const no of ['', 'text', '42', '"x"', '{"a":1,', '{a:1}', '[x]', '{"a":1}\n{"b":2}', '['.repeat(50_000) + ']'.repeat(50_000)]) assert.equal(formatJson(no), null, no.slice(0, 20))

const seen = Array.from({ length: CHAT_TIPS.length }, (_, i) => tipAt(CHAT_TIPS, 'chat-1', i * 40_000))
assert.equal(new Set(seen).size, CHAT_TIPS.length); assert.equal(tipAt([], 'x', 0), null)
assert.notDeepEqual(seen, Array.from({ length: CHAT_TIPS.length }, (_, i) => tipAt(CHAT_TIPS, 'chat-2', i * 40_000)))
for (const t of CHAT_TIPS) assert(`${t.command ?? ''} ${t.text}`.length <= 72, `too long: ${t.text}`)
console.log('chatText: ok')
