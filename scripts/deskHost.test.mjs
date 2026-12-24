// New Chats on the chat host outlive a server restart: a chat answers, the server is killed and started again, the
// chat is picked up (alive, same process) and answers again; an approval asked before a restart can be answered after
// it. Haiku, a few short turns (a few cents). Own host on :4322 and server on :4323, own data folder.
//   OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/deskHost.test.mjs
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// The installed hook reports only to a server that has its token (ADR 0034).
const hookToken = JSON.parse(readFileSync(join(homedir(), '.the-observer', 'config.json'), 'utf8')).token ?? ''
const HOST_PORT = 4322
const PORT = 4323
const base = `http://127.0.0.1:${PORT}`
const token = randomBytes(16).toString('hex')
const work = mkdtempSync(join(tmpdir(), 'observer-host-'))
const project = join(work, 'project')
mkdirSync(project)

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

const killTree = p => spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' })
const host = spawn(process.execPath, [join(root, 'scripts', 'deskHost.mjs')], {
  stdio: 'ignore', env: { ...process.env, OBSERVER_DESK_HOST_PORT: String(HOST_PORT), OBSERVER_DESK_HOST_TOKEN: token },
})
let server
const startServer = () => {
  server = spawn(process.execPath, [process.env.OBSERVER_TEST_SERVER || join(root, '.output', 'server', 'index.mjs')], {
    cwd: root, stdio: 'ignore',
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(PORT), OBSERVER_DATA_DIR: join(work, 'data'), OBSERVER_SPOOL_DIR: join(work, 'spool'),
      OBSERVER_TOKEN: hookToken, OBSERVER_URL: `${base}/api/events`, OBSERVER_DESK_SETTINGS: settingsFile,
      OBSERVER_DESK_HOST: `http://127.0.0.1:${HOST_PORT}`, OBSERVER_DESK_HOST_TOKEN: token,
    },
  })
}
const H = { 'content-type': 'application/json', origin: base }
const post = async (p, body) => {
  const r = await fetch(base + p, { method: 'POST', headers: H, body: JSON.stringify(body ?? {}) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${p} ${r.status} ${j.statusMessage ?? j.message ?? ''}`)
  return j
}
const detail = id => fetch(`${base}/api/sessions/${id}`).then(r => r.json())
// Approving needs the hash of the whole request, as the card reads it.
const approve = async id => post(`/api/approvals/${id}/decide`, { behavior: 'allow', seen: (await (await fetch(`${base}/api/approvals/${id}/input`)).json()).hash })
const hostChats = () => fetch(`http://127.0.0.1:${HOST_PORT}/chats`, { headers: { 'x-desk-token': token } }).then(r => r.json())
const wait = async (fn, ms, what) => {
  for (const t = Date.now(); Date.now() - t < ms; await new Promise(r => setTimeout(r, 1000))) { const v = await fn().catch(() => null); if (v) return v }
  throw new Error(`timeout: ${what}`)
}
const up = () => wait(async () => (await fetch(`${base}/api/health`)).ok, 30000, 'server up')
const answered = (id, word) => wait(async () => { const x = await detail(id); return x.session.status === 'your_turn' && x.messages.some(m => m.role === 'assistant' && new RegExp(word, 'i').test(m.text)) && x }, 120000, `answer "${word}"`)
const restart = async () => { killTree(server); await new Promise(r => setTimeout(r, 500)); startServer(); await up() }

startServer()
try {
  await up()
  const { id } = await post('/api/desk/start', { cwd: project, model: 'haiku', mode: 'default', prompt: 'Reply with the single word: one' })
  await answered(id, 'one')
  const pid = (await hostChats()).find(c => c.id === id)?.pid
  assert.ok(pid, 'the chat runs on the host')
  console.log('turn 1 ok, pid', pid)

  await restart()
  let d = await wait(async () => { const x = await detail(id); return x.session.desk?.alive && x }, 20000, 'picked up after restart')
  assert.equal((await hostChats()).find(c => c.id === id)?.pid, pid, 'same process')
  console.log('picked up after restart; model', d.session.desk.model)
  await post(`/api/desk/${id}/send`, { text: 'Reply with the single word: two' })
  await answered(id, 'two')
  console.log('turn 2 ok after restart')

  // An approval asked before a restart, answered after it.
  await post(`/api/desk/${id}/send`, { text: 'Use the Write tool to create host.txt in the current folder containing the word host. Then reply with the single word: written' })
  await wait(async () => (await detail(id)).session.openApproval, 120000, 'approval')
  await restart()
  const appr = await wait(async () => { const x = await detail(id); return x.session.desk?.alive && x.session.openApproval }, 20000, 'approval still open after restart')
  await approve(appr.id)
  await wait(async () => existsSync(join(project, 'host.txt')), 60000, 'file written after approving')
  await answered(id, 'written')
  console.log('approval across restart ok')

  // Messages sent during a long command wait on the server, also over a restart, and then reach the conversation.
  await post(`/api/desk/${id}/mode`, { mode: 'bypassPermissions' }).catch(() => {})
  await post(`/api/desk/${id}/send`, { text: 'Run this exact command in the foreground with a timeout of 60000: node -e "setTimeout(()=>{},25000)" . Then reply with the single word: slept' })
  await wait(async () => { const x = await detail(id); if (x.session.openApproval) await approve(x.session.openApproval.id); return x.tools.some(t => /setTimeout/.test(t.input_summary ?? '') && !t.ended_at) && !x.session.openApproval }, 60000, 'the long command runs')
  const mine = ['Also say the word: apple', 'And the word: pear']
  for (const text of mine) await post(`/api/desk/${id}/send`, { text })
  const texts = async () => (await detail(id)).session.desk?.queued?.map(q => q.text)
  await wait(async () => assert.deepEqual(await texts(), mine) ?? true, 5000, 'both messages wait')
  await restart()
  await wait(async () => assert.deepEqual(await texts(), mine) ?? true, 8000, 'both still wait after the restart')
  await wait(async () => { const x = await detail(id); return !x.session.desk.queued.length && mine.every(t => x.chat.some(c => c.kind === 'user' && c.text === t)) }, 60000, 'both are in the conversation and wait no more')
  console.log('messages during a command ok')

  await post(`/api/desk/${id}/close`)
  await wait(async () => (await hostChats()).find(c => c.id === id)?.exited, 15000, 'chat ended on close')
  console.log('deskHost.test: ok')
} finally {
  killTree(server)
  killTree(host)
}
