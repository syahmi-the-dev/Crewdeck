// What the chat does to text: JSON laid out without changing it, and the tips' order.
import assert from 'node:assert/strict'
import { looksLikeFile } from '../app/composables/useCodePanel.ts'
import { readFileSync } from 'node:fs'
import { formatJson } from '../app/utils/jsonText.ts'
import { serverText } from '../shared/serverTexts.ts'
import { CHAT_TIPS, tipAt } from '../app/utils/chatTips.ts'

assert.equal(formatJson('{"a":1,"b":[1,2],"c":{}}'), '{\n  "a": 1,\n  "b": [1, 2],\n  "c": {}\n}')
assert.equal(formatJson('[{"id":1,"ok":true},{"id":2,"list":[{"x":null}]}]'), '[\n  { "id": 1, "ok": true },\n  {\n    "id": 2,\n    "list": [\n      { "x": null }\n    ]\n  }\n]')
// Exactly as written: long numbers, escapes, repeated keys, and brackets inside text.
assert.equal(formatJson('{"n":12345678901234567890.10,"n":1e5}'), '{\n  "n": 12345678901234567890.10,\n  "n": 1e5\n}')
assert.equal(formatJson(String.raw`{"s":"a\"}, [\u00e9 \\","t":"x: {y}"}`), '{\n  "s": "a\\"}, [\\u00e9 \\\\",\n  "t": "x: {y}"\n}')
const big = JSON.stringify({ list: Array.from({ length: 300 }, (_, i) => ({ i, name: `n${i}`, deep: [[i], { a: [] }] })) })
assert.deepEqual(JSON.parse(formatJson(big)), JSON.parse(big)); assert.equal(formatJson(formatJson(big)), formatJson(big))
for (const no of ['', 'text', '42', '"x"', '{"a":1,', '{a:1}', '[x]', '{"a":1}\n{"b":2}', '['.repeat(50_000) + ']'.repeat(50_000), '['.repeat(500) + '1' + ']'.repeat(500)]) assert.equal(formatJson(no), null, no.slice(0, 20))

const seen = Array.from({ length: CHAT_TIPS.length }, (_, i) => tipAt(CHAT_TIPS, 'chat-1', i * 40_000))
assert.equal(new Set(seen).size, CHAT_TIPS.length); assert.equal(tipAt([], 'x', 0), null)
assert.notDeepEqual(seen, Array.from({ length: CHAT_TIPS.length }, (_, i) => tipAt(CHAT_TIPS, 'chat-2', i * 40_000)))
for (const t of CHAT_TIPS) assert(`${t.command ?? ''} ${t.text}`.length <= 72, `too long: ${t.text}`)
// What's new: the newest entry is the version in package.json.
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
assert.equal(/^## (\S+)/m.exec(read('CHANGELOG.md'))[1], JSON.parse(read('package.json')).version, 'CHANGELOG.md has no entry for this version')
// The server's texts in another language: whole, with a name in it, and what must stay as it is.
const ms = { 'Session not found': 'Sesi tidak ditemui', '{agent} finished': '{agent} selesai', 'Needs approval: {what}': 'Perlu kelulusan: {what}', 'Failed: {error}': 'Gagal: {error}', '{n} background subagents working': '{n} subejen bekerja', 'Finished': 'x' }
for (const [en, want] of [['Session not found', 'Sesi tidak ditemui'], ['Explore finished', 'Explore selesai'], ['Needs approval: Bash: rm x\ny', 'Perlu kelulusan: Bash: rm x\ny'],
  ['Failed: {agent} finished', 'Gagal: {agent} finished'], ['3 background subagents working', '3 subejen bekerja'], ['Bash: tests finished', 'Bash: tests finished'], ['Finished', 'Finished'], ['Task added: a', 'Task added: a'], ['constructor', 'constructor']]) assert.equal(serverText(en, ms), want)
// What becomes a link to the code panel: file names, full paths (spaces allowed), not command lines.
for (const s of ['posts.txt', 'a.png', 'C:\\Users\\Jo Doe\\a b.txt', 'C:/Users/Jo Doe/x.png:3', '/Users/jo doe/a.md', 'src/a.ts:12-30']) assert(looksLikeFile(s), s)
for (const s of ['npm test', 'C:\\x\\node.exe a.js', 'node C:\\a.js', '/clear a.txt', 'C:/x/run.sh --out b.txt', 'C:\\a.txt D:\\b.txt', 'https://x.y/a.png']) assert(!looksLikeFile(s), s)

console.log('chatText: ok')
