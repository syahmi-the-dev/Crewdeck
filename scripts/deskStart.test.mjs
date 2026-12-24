// New Chat when `claude` can't be started (e.g. while npm updates Claude Code): the chat waits and retries, Close
// during the wait leaves it Failed with the prompt kept (also after a server restart), and a chat whose `claude` comes
// back during the wait starts and answers (Haiku, a cent). Own server on :4321, own data folder.
//   OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/deskStart.test.mjs
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// The installed hook reports only to a server that has its token (ADR 0034).
const hookToken = JSON.parse(readFileSync(join(homedir(), '.the-observer', 'config.json'), 'utf8')).token ?? ''
const PORT = 4321
const base = `http://127.0.0.1:${PORT}`
const work = mkdtempSync(join(tmpdir(), 'observer-start-'))
const project = join(work, 'project')
mkdirSync(project)
mkdirSync(join(work, 'bin'))
const fakeBin = join(work, 'bin', 'claude.exe') // missing until the test puts Claude Code there
const realBin = join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
assert.ok(existsSync(realBin), `Claude Code installed with npm (${realBin})`)

// The installed hook entries, pointed at this repo's hook, as in desk.test.mjs.
const user = JSON.parse(readFileSync(join(homedir(), '.claude', 'settings.json'), 'utf8'))
const hook = join(root, 'hooks', 'hook.mjs').replace(/\\/g, '/')
const hooks = {}
for (const [ev, groups] of Object.entries(user.hooks ?? {})) {
  const ours = groups.flatMap(g => (g.hooks ?? []).filter(h => /the-observer[\\/]hook\.mjs/.test(h.command ?? '')).map(h => ({ matcher: g.matcher, hooks: [{ ...h, command: h.command.replace(/"[^"]*the-observer[\\/]hook\.mjs"/, `"${hook}"`) }] })))
  if (ours.length) hooks[ev] = ours
}
const settingsFile = join(work, 'settings.json')
writeFileSync(settingsFile, JSON.stringify({ hooks }))

// No `claude` on PATH, and CLAUDE_BIN pointing at a file that isn't there yet.
const PATH = (process.env.PATH ?? '').split(delimiter).filter(p => !existsSync(join(p, 'claude.cmd')) && !existsSync(join(p, 'claude.exe'))).join(delimiter)
let server
const startServer = () => {
  server = spawn(process.execPath, [process.env.OBSERVER_TEST_SERVER || join(root, '.output', 'server', 'index.mjs')], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, PATH, CLAUDE_BIN: fakeBin, HOST: '127.0.0.1', PORT: String(PORT), OBSERVER_DATA_DIR: join(work, 'data'), OBSERVER_SPOOL_DIR: join(work, 'spool'), OBSERVER_TOKEN: hookToken, OBSERVER_URL: `${base}/api/events`, OBSERVER_DESK_SETTINGS: settingsFile },
  })
}
const stopServer = () => spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' })
const H = { 'content-type': 'application/json', origin: base }
const post = async (p, body) => {
  const r = await fetch(base + p, { method: 'POST', headers: H, body: JSON.stringify(body ?? {}) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${p} ${r.status} ${j.statusMessage ?? j.message ?? ''}`)
  return j
}
const detail = id => fetch(`${base}/api/sessions/${id}`).then(r => r.json())
const wait = async (fn, ms, what) => {
  for (const t = Date.now(); Date.now() - t < ms; await new Promise(r => setTimeout(r, 1000))) { const v = await fn().catch(() => null); if (v) return v }
  throw new Error(`timeout: ${what}`)
}
const up = () => wait(async () => (await fetch(`${base}/api/health`)).ok, 30000, 'server up')

startServer()
try {
  await up()
  // 1. Not there: retrying, then Close → Failed, prompt kept, and still so after a restart.
  const a = (await post('/api/desk/start', { cwd: project, model: 'haiku', mode: 'default', prompt: 'first message A' })).id
  const err = await wait(async () => (await detail(a)).session.desk?.error?.match(/Retrying/) && (await detail(a)).session.desk.error, 20000, 'retrying shown')
  console.log('A:', err)
  await post(`/api/desk/${a}/close`)
  let d = await detail(a)
  assert.equal(d.session.status, 'failed')
  assert.match(d.session.failureReason ?? d.session.statusDetail ?? '', /did not start/)
  assert.ok(d.messages.some(m => m.role === 'user' && m.text === 'first message A'), 'the prompt is kept')
  stopServer()
  startServer()
  await up()
  d = await detail(a)
  assert.equal(d.session.status, 'failed', 'Failed survives a restart')
  console.log('A: Failed, kept after restart')

  // 2. Comes back during the wait: the retried start runs and Claude answers the first message.
  const b = (await post('/api/desk/start', { cwd: project, model: 'haiku', mode: 'default', prompt: 'Reply with the single word: pong' })).id
  await wait(async () => /Retrying/.test((await detail(b)).session.desk?.error ?? ''), 20000, 'B retrying')
  linkSync(realBin, fakeBin)
  d = await wait(async () => { const x = await detail(b); return x.session.status === 'your_turn' && x.messages.some(m => m.role === 'assistant') && x }, 120000, 'B answered')
  console.log('B answered:', d.messages.find(m => m.role === 'assistant').text.slice(0, 40))
  assert.ok(d.messages.some(m => m.role === 'user' && /pong/.test(m.text)), 'the first message reached Claude')
  console.log('deskStart.test: ok')
} finally {
  stopServer()
}
