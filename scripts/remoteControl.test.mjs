// Remote Control's connection and the board's rule for running chats, against a real build. A stand-in for the chat host
// plays Claude Code, so every case can be produced: lost, came back, taken over, Rewind, /clear, a server restart.
//   OBSERVER_TEST_SERVER=<BUILD>/server/index.mjs node scripts/remoteControl.test.mjs   (~1 min, no Claude call; server on :4326, stand-in on :4327)
// The server still looks for Claude Code on this computer before it starts a chat; the stand-in never runs it.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterBridgeState, remoteLink } from '../shared/remoteLink.ts'

const root = join(import.meta.dirname, '..')
const PORT = 4326
const base = `http://127.0.0.1:${PORT}`
const TOKEN = 't'.repeat(48)
const work = mkdtempSync(join(tmpdir(), 'obs-remote-'))
const project = join(root, 'docs') // only its path is used; a folder in the system temp folder is kept off the board
const sleep = ms => new Promise(r => setTimeout(r, ms))
const wait = async (what, fn, ms = 10_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const v = await fn(); if (v) return v } throw new Error(`timeout: ${what}`) }

// ---- the stand-in: /spawn, /write, /chats and /events as in deskHost.mjs ----
const chats = new Map() // host id → { id, sid, link, asked, refuse }
let stream = null
let epoch = 0
const emit = ev => stream?.write(`${JSON.stringify(ev)}\n`)
const out = (c, m) => emit({ id: c.id, t: 'out', line: JSON.stringify(m) })
const bridge = (c, m) => { const line = { type: 'system', subtype: 'bridge_state', session_id: c.sid, ...m }; c.link = afterBridgeState(c.link, line); out(c, line) }
const initLine = c => ({ type: 'system', subtype: 'init', session_id: c.sid, model: 'claude-haiku-5-5' })
const host = http.createServer(async (req, res) => {
  const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o)) }
  if (req.url === '/events') { res.writeHead(200); res.write('{"t":"ping"}\n'); stream = res; return }
  if (req.url === '/chats') return json([...chats.values()].map(c => ({ id: c.id, pid: 1, cwd: project, started: true, exited: !!c.exited, code: null, error: null, stderr: '', init: JSON.stringify(initLine(c)), initId: null, initResponse: null, open: [], link: c.link, remote: c.link && !c.link.lost ? c.link.url : null, queued: [] })))
  let raw = ''
  for await (const x of req) raw += x
  const b = raw ? JSON.parse(raw) : {}
  if (req.url === '/spawn') { const c = { id: b.id, sid: b.id, args: b.args, link: null, asked: [] }; chats.set(b.id, c); json({ pid: 1 }); setTimeout(() => out(c, initLine(c)), 50); return }
  json({ ok: true })
  const c = chats.get(b.id)
  if (req.url === '/end' || req.url === '/kill') { if (!c.exited) { c.exited = true; emit({ id: c.id, t: 'exit', code: 0 }) } return }
  for (const l of String(b.data ?? '').split('\n').filter(Boolean)) {
    const m = JSON.parse(l)
    if (m.type === 'user') c.prompted = true
    if (m.type !== 'control_request') continue
    let response = { subtype: 'success', request_id: m.request_id, response: {} }
    // As Claude Code 2.1.358: an effort sent alone turns Ultracode off.
    if (m.request.subtype === 'apply_flag_settings') { const s = m.request.settings; if (s.effortLevel) c.effort = s.effortLevel; c.ultra = s.ultracode ?? (s.effortLevel ? false : c.ultra); c.ultraBeforePrompt ??= !c.prompted }
    if (m.request.subtype === 'get_settings') response.response = { applied: { ...(c.effort ? { effort: c.effort } : {}), ultracode: !!c.ultra, ultracodeRequested: !!c.ultra, ultracodeAvailable: true } }
    if (m.request.subtype === 'remote_control') {
      c.asked.push(m.request.enabled)
      if (c.refuse) response = { subtype: 'error', request_id: m.request_id, error: 'no connection' }
      else if (m.request.enabled) { response.response = { session_url: `https://claude.ai/code/session_${++epoch}`, bridge_epoch: epoch }; c.link = remoteLink(response.response) }
      else c.link = null
    }
    setTimeout(() => out(c, { type: 'control_response', response }), 20)
  }
})
await new Promise(r => host.listen(4327, '127.0.0.1', r))

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(OBSERVER_|HOST$|NITRO_)/.test(k)))
let server
const start = async () => {
  server = spawn(process.execPath, [process.env.OBSERVER_TEST_SERVER || join(root, '.output/server/index.mjs')], { cwd: root, stdio: 'ignore', env: { ...env, HOST: '127.0.0.1', PORT: String(PORT), OBSERVER_DATA_DIR: join(work, 'data'), OBSERVER_SPOOL_DIR: join(work, 'spool'), OBSERVER_TOKEN: TOKEN, OBSERVER_DESK_HOST: 'http://127.0.0.1:4327', OBSERVER_DESK_HOST_TOKEN: 'x' } })
  await wait('server up', () => fetch(`${base}/api/hello`).then(r => r.ok, () => false), 30_000)
  await wait('server listens to the host', () => stream && !stream.destroyed)
}
const stop = async () => { const gone = new Promise(r => server.once('exit', r)); server.kill(); await gone; stream = null }
const post = async (path, body) => { const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${path} ${r.status} ${j.statusMessage}`); return j }
const desk = async sid => (await (await fetch(`${base}/api/sessions/${sid}`)).json()).session.desk
const state = async (sid) => { const d = await desk(sid); return d?.remoteLost ?? (d?.remote ? 'on' : 'off') }
const becomes = (sid, want, ms) => wait(`${sid.slice(0, 8)} ${want}`, async () => await state(sid) === want, ms)
const hook = (sid, name, ts, extra = {}) => fetch(`${base}/api/events`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-observer-token': TOKEN }, body: JSON.stringify({ session_id: sid, cwd: project, hook_event_name: name, transcript_path: join(work, `${sid}.jsonl`), ...extra, _observer: { ts, runtime: 'claude-code', source: 'Desk', v: 11 } }) })
const onBoard = async sid => (await (await fetch(`${base}/api/live`)).json()).sessions.some(s => s.id === sid)
const sql = (q, ...a) => { const db = new Database(join(work, 'data', 'observer.db')); try { return db.prepare(q).reader ? db.prepare(q).get(...a) : db.prepare(q).run(...a) } finally { db.close() } }
const wanted = sid => sql('SELECT desk_remote AS r FROM sessions WHERE id = ?', sid).r
const ok = msg => console.log(`ok   ${msg}`)

let failed = false
try {
  // ---- the pure part ----
  const link = remoteLink({ session_url: 'u', bridge_epoch: 3 })
  assert.equal(remoteLink({}), null)
  assert.equal(afterBridgeState(null, { state: 'failed' }), null)
  assert.equal(afterBridgeState(link, { state: 'ready' }), link)
  assert.equal(afterBridgeState(link, { state: 'failed', bridge_epoch: 2 }), link, 'an earlier connection')
  assert.equal(afterBridgeState(link, { state: 'failed', bridge_epoch: 3 }).lost, 'dropped')
  assert.equal(afterBridgeState(link, { state: 'failed', failure_kind: 'ended_elsewhere' }).lost, 'elsewhere')
  assert.equal(afterBridgeState(link, { state: 'policy_disabled' }).lost, 'policy')

  await start()
  const { id: a } = await post('/api/desk/start', { cwd: project, model: 'haiku', mode: 'default', prompt: 'hello' })
  const ts = Date.now()
  writeFileSync(join(work, `${a}.jsonl`), `${JSON.stringify({ type: 'user', uuid: randomUUID(), parentUuid: null, sessionId: a, timestamp: new Date(ts).toISOString(), message: { role: 'user', content: 'hello' } })}\n`)
  await hook(a, 'SessionStart', ts - 5, { source: 'startup' })
  await hook(a, 'UserPromptSubmit', ts, { prompt: 'hello' })
  await hook(a, 'Stop', ts + 5, { last_assistant_message: 'hi' })
  const A = chats.get(a)

  await post(`/api/desk/${a}/remote`, { enabled: true })
  await becomes(a, 'on')
  bridge(A, { state: 'connected', bridge_epoch: 1 })
  bridge(A, { state: 'failed', bridge_epoch: 1 })
  await becomes(a, 'dropped')
  bridge(A, { state: 'connected', bridge_epoch: 1, recovered: true })
  await becomes(a, 'on')
  ok('lost, and back by itself')

  bridge(A, { state: 'failed', bridge_epoch: 1 })
  await becomes(a, 'dropped')
  await becomes(a, 'on', 25_000)
  assert.deepEqual(A.asked, [true, true])
  ok('connected again by Crewdeck after 20 s')

  bridge(A, { state: 'failed', bridge_epoch: 2 })
  await becomes(a, 'dropped')
  await sleep(22_000)
  assert.equal(A.asked.length, 2, 'only once in 10 minutes')
  A.refuse = true
  await assert.rejects(post(`/api/desk/${a}/remote`, { enabled: true }), /no connection/)
  assert.equal(await state(a), 'dropped')
  A.refuse = false
  await post(`/api/desk/${a}/remote`, { enabled: true })
  await becomes(a, 'on')
  ok('no second try by itself; the Reconnect button, refused and then working')

  const { id: b } = await post(`/api/desk/${a}/rewind`, { ts, conversation: true })
  await becomes(b, 'on')
  assert.deepEqual([wanted(a), wanted(b)], [0, 1])
  ok('Rewind: on again in the new chat')

  const B = chats.get(b)
  const c = B.sid = randomUUID()
  out(B, initLine(B))
  await becomes(c, 'on')
  assert.deepEqual([wanted(b), wanted(c)], [0, 1])
  ok('/clear: still on, and remembered for the new id')

  await stop()
  bridge(B, { state: 'failed', bridge_epoch: B.link.epoch })
  await start()
  await becomes(c, 'dropped')
  ok('lost while the server restarted: shown')

  bridge(B, { state: 'failed', failure_kind: 'ended_elsewhere', bridge_epoch: B.link.epoch })
  await becomes(c, 'elsewhere')
  assert.equal(wanted(c), 0)
  B.refuse = true
  await post(`/api/desk/${c}/remote`, { enabled: false })
  await becomes(c, 'off')
  ok('taken over elsewhere: not wanted any more; turning a lost one off always works')

  sql("UPDATE sessions SET last_event_at = ?, status = 'idle' WHERE id IN (?, ?)", Date.now() - 48 * 3600_000, a, c)
  assert.equal(await onBoard(c), true, 'quiet for two days, still running')
  assert.equal(await onBoard(a), false, 'quiet for two days, not running')
  await post(`/api/desk/${c}/settings`, { effort: 'high' })
  await post(`/api/desk/${c}/settings`, { model: 'sonnet' })
  const kept = () => { const r = sql('SELECT desk_model AS m, desk_effort AS e FROM sessions WHERE id = ?', c); return `${r.m} ${r.e}` }
  await wait('model and effort kept', () => kept() === 'sonnet high')
  await stop()
  await start()
  await wait('picked up again', async () => (await desk(c))?.alive)
  assert.equal((await desk(c)).model, 'sonnet', 'not the model of the line from before the switch')
  assert.equal(kept(), 'sonnet high')
  B.exited = true
  emit({ id: B.id, t: 'exit', code: 0 })
  await wait('off the board', async () => !await onBoard(c))
  ok('a running chat stays on the board after a day, an ended one does not')

  await stop()
  await start()
  await post(`/api/desk/${c}/send`, { text: 'again' })
  const again = await wait('resumed', () => chats.get(c))
  assert.ok(again.args.includes(c))
  assert.equal(again.args[again.args.indexOf('--effort') + 1], 'high')
  assert.equal(again.args[again.args.indexOf('--model') + 1], 'sonnet')
  assert.equal(A.args.includes('--effort'), false, 'none chosen: the default stays')
  ok('the model and effort of a chat are back when it resumes after a restart')

  const { id: u } = await post('/api/desk/start', { cwd: project, model: 'opus', effort: 'low', ultracode: true, mode: 'default', prompt: 'hello' })
  const U = await wait('started', () => chats.get(u))
  await wait('Ultracode shown', async () => (await desk(u))?.ultracode)
  assert.equal(U.ultraBeforePrompt, true, 'on before the first message')
  await post(`/api/desk/${u}/settings`, { effort: 'max' })
  await wait('effort shown', async () => (await desk(u)).effort === 'max')
  assert.equal(U.ultra, true, 'another effort leaves it on')
  await assert.rejects(post(`/api/desk/${u}/settings`, { ultracode: 'yes' }), /Not a valid/)
  const keptUltra = () => sql('SELECT desk_ultracode AS u FROM sessions WHERE id = ?', u).u
  await wait('kept', () => keptUltra() === 1)
  await stop()
  U.exited = true
  await start()
  await post(`/api/desk/${u}/send`, { text: 'again' })
  const U2 = await wait('resumed', () => chats.get(u) !== U && chats.get(u))
  await wait('on again', () => U2.ultra)
  await post(`/api/desk/${u}/settings`, { ultracode: false })
  await wait('off', async () => !(await desk(u)).ultracode && keptUltra() === 0)
  assert.equal(chats.get(c).ultra ?? false, false, 'a chat without it is not touched')
  ok('Ultracode: on from the first message, kept with another effort and after a restart, and off again')

  const put = async (body) => { const r = await fetch(`${base}/api/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) }); const s = await r.json(); return [s.newChatModel, s.newChatEffort] }
  assert.deepEqual(await put({ newChatModel: 'opus', newChatEffort: 'high' }), ['opus', 'high'])
  assert.deepEqual(await put({ newChatModel: 'a b; c', newChatEffort: 'huge' }), ['last', 'last'])
  ok('the model and effort new chats start with')

  await put({ newChatInstructions: 'Answer in "simple" English.\nAlways.' })
  const own = await post('/api/desk/start', { cwd: project, model: 'haiku', mode: 'default', prompt: 'hi' })
  const O = await wait('started', () => chats.get(own.id))
  const system = c => c.args[c.args.indexOf('--append-system-prompt') + 1]
  assert.ok(system(O).endsWith('\nAnswer in "simple" English.\nAlways.'), system(O))
  assert.ok(!system(A).includes('own instructions'), 'none set: nothing added')
  ok('the instructions from Settings go to a new chat')
} catch (err) { failed = true; console.log('FAIL', err) } finally {
  await stop().catch(() => {})
  host.closeAllConnections()
  host.close()
  await sleep(300)
  rmSync(work, { recursive: true, force: true, maxRetries: 5 })
}
console.log(failed ? 'remoteControl: failed' : 'remoteControl: ok')
process.exit(failed ? 1 : 0)
