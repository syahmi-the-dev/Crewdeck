// The dashboard's key and the hook's check that it talks to Crewdeck (ADR 0034), against a real build.
//   OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/dashboardKey.test.mjs   (~10 s, no Claude; server on :4324, an impostor on :4325)
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const PORT = 4324
const base = `http://127.0.0.1:${PORT}`
const KEY = 'k'.repeat(64)
const TOKEN = 't'.repeat(48)
const work = mkdtempSync(join(tmpdir(), 'obs-key-'))
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(OBSERVER_|HOST$|NITRO_)/.test(k)))
const server = spawn(process.execPath, [process.env.OBSERVER_TEST_SERVER || join(root, '.output/server/index.mjs')], {
  cwd: root, stdio: 'ignore', env: { ...env, PORT: String(PORT), OBSERVER_DATA_DIR: join(work, 'data'), OBSERVER_SPOOL_DIR: join(work, 'spool'), OBSERVER_TOKEN: TOKEN, OBSERVER_DASHBOARD_KEY: KEY },
})
const get = (path, headers = {}, opts = {}) => fetch(base + path, { headers, redirect: 'manual', ...opts })
const status = async (...a) => (await get(...a)).status
const sleep = ms => new Promise(r => setTimeout(r, ms))

// The hook as installed: a copy with its own config.json, so its spool is ours.
const hookDir = join(work, 'hook')
mkdirSync(hookDir)
copyFileSync(join(root, 'hooks/hook.mjs'), join(hookDir, 'hook.mjs'))
const spool = join(hookDir, 'spool.jsonl')
function runHook(port, payload, extra = {}) {
  writeFileSync(join(hookDir, 'config.json'), JSON.stringify({ url: `http://127.0.0.1:${port}/api/events`, token: TOKEN }))
  const p = spawn(process.execPath, [join(hookDir, 'hook.mjs')], { env: { ...env, ...extra }, stdio: ['pipe', 'pipe', 'ignore'] })
  let out = ''
  p.stdout.on('data', (d) => { out += d })
  p.stdin.end(JSON.stringify({ session_id: randomUUID(), cwd: 'C:/Projects/bookshop', transcript_path: '', ...payload }))
  return new Promise(r => p.on('exit', code => r({ code, out })))
}

let impostor
try {
  for (let i = 0; i < 100; i++) { if (await get('/api/hello').then(r => r.ok, () => false)) break; await sleep(100) }

  // Nothing without the cookie, from any side.
  for (const p of ['/api/live', '/api/stream', '/api/settings', '/api/health', '/api/projects', '/api/code/file?path=C:/a', '//api/live', '/api/live/', '/_nuxt/../api/live']) assert.equal(await status(p), 401, p)
  assert.equal(await status('/api/settings', { origin: base, 'content-type': 'application/json' }, { method: 'PUT', body: '{}' }), 401)
  assert.equal(await status('/api/ticket', { origin: base }, { method: 'POST' }), 401)
  assert.equal(await status('/api/live', { 'x-crewdeck-key': 'k' }), 401)
  assert.equal(await status('/api/live', { cookie: `crewdeck_${PORT}=${KEY}` }), 401, 'the key itself is not the cookie')
  const page = await get('/')
  assert.equal(page.status, 401)
  assert.match(await page.text(), /not signed in/)

  // Proof: only for a real nonce, and different for the hook and the launcher.
  const nonce = 'a'.repeat(32)
  const mac = (k, w) => createHmac('sha256', k).update(`${w}:${nonce}`).digest('hex')
  const hello = await (await get(`/api/hello?nonce=${nonce}`)).json()
  assert.deepEqual([hello.hook, hello.dashboard], [mac(TOKEN, 'hook'), mac(KEY, 'dashboard')])
  assert.equal((await (await get('/api/hello?nonce=cookie')).json()).dashboard, null)

  // A ticket signs a browser in, once.
  const { ticket } = await (await get('/api/ticket', { 'x-crewdeck-key': KEY }, { method: 'POST' })).json()
  const first = await get(`/?session=abc&ticket=${ticket}`)
  assert.deepEqual([first.status, first.headers.get('location')], [302, '/?session=abc'])
  const set = first.headers.get('set-cookie')
  assert.match(set, /HttpOnly/i); assert.match(set, /SameSite=Strict/i)
  assert.ok(!set.includes(KEY))
  assert.equal(await status(`/?ticket=${ticket}`), 401, 'a ticket worked twice')
  const cookie = set.split(';')[0]
  assert.equal(await status('/api/live', { cookie }), 200)
  assert.equal(await status('/', { cookie }), 200)
  const raw = (path, headers = {}) => new Promise((done) => { http.get({ host: '127.0.0.1', port: PORT, path, headers }, (r) => { r.resume(); done(r) }) })
  for (const p of ['//evil.example/', '/\\evil.example/']) assert.match((await raw(`${p}?ticket=x`, { cookie })).headers.location, /^\/evil/, 'leads to another site')
  // fetch() tidies a path up; a hostile program does not.
  for (const [p, code] of [['/api/files/../../preview/x', 401], ['//x/preview/../../api/live', 401], ['/api/files/..%2f..%2fpreview/x', 401], ['//api/live', 401], ['/preview/../api/live', 404], ['/preview/x/y', 404]]) assert.equal((await raw(p)).statusCode, code, p)
  assert.equal(await status('/api/live', { cookie, 'sec-fetch-site': 'cross-site' }), 403, 'the older guards still count')

  // A preview's own files are asked for by a sandboxed frame, which sends no cookie: the token in the path is enough.
  mkdirSync(join(work, 'site'))
  writeFileSync(join(work, 'site', 'a.html'), '<p>preview</p>')
  const { url } = await (await get(`/api/preview/url?path=${encodeURIComponent(join(work, 'site', 'a.html'))}`, { cookie })).json()
  const shown = await get(url)
  assert.equal(shown.status, 200)
  assert.match(shown.headers.get('content-security-policy'), /^sandbox /)

  // The hook reaches Crewdeck with its own token, and a wrong one does not.
  assert.equal(await status('/api/events', { 'content-type': 'application/json' }, { method: 'POST', body: '{}' }), 401)
  await runHook(PORT, { hook_event_name: 'UserPromptSubmit', prompt: 'hello there' })
  assert.ok(!existsSync(spool), 'the event was spooled instead of sent')
  assert.match(await (await get('/api/live', { cookie })).text(), /hello there/)

  // Something else on the port: it gets no token and no event, its "allow" is ignored, and the event waits in the spool.
  const seen = []
  impostor = http.createServer((req, res) => {
    let body = ''
    req.on('data', (d) => { body += d }).on('end', () => {
      seen.push(`${req.method} ${req.url} ${JSON.stringify(req.headers)} ${body}`)
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, name: 'Crewdeck', hook: 'f'.repeat(64), waitMs: 5000, state: 'allow' }))
    })
  }).listen(4325, '127.0.0.1')
  await sleep(100)
  const r = await runHook(4325, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'SECRETCOMMAND' } })
  assert.deepEqual([r.code, r.out], [0, ''])
  assert.ok(seen.length && seen.every(s => s.startsWith('GET /api/hello?nonce=') && !s.includes(TOKEN) && !s.includes('SECRETCOMMAND')), seen.join('\n'))
  assert.match(readFileSync(spool, 'utf8'), /SECRETCOMMAND/)

  // OBSERVER_URL may only point at this computer.
  rmSync(spool)
  await runHook(PORT, { hook_event_name: 'UserPromptSubmit', prompt: 'still at home' }, { OBSERVER_URL: 'http://other.invalid/api/events' })
  assert.match(await (await get('/api/live', { cookie })).text(), /still at home/)
  console.log('dashboardKey: ok')
} finally {
  impostor?.close()
  server.kill()
  await sleep(300)
  rmSync(work, { recursive: true, force: true, maxRetries: 5 })
}
