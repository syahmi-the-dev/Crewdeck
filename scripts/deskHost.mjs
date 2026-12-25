#!/usr/bin/env node
// Crewdeck's chat host: runs the Claude Code processes of New Chats ("Desk chats") apart from the web server, so the
// server can restart (a rebuild, a UI fix) while the chats keep running. The launcher (scripts/desk.mjs) starts it
// before the server; the server drives the chats through this small local API (server/utils/deskHost.ts):
//   POST /spawn {id, exe, args, cwd, env}   start one chat's claude process
//   POST /write {id, data}   POST /end {id}   POST /kill {id}
//   GET  /chats    what runs (and what ended while no server listened), with what a restarted server needs to pick a
//                  chat up again: Claude's `system init` line, its answer to `initialize`, the open approval requests
//   GET  /events   one NDJSON stream of every chat's output lines, stderr and exits. Events that come while no server
//                  listens wait here and are sent first when it connects again.
// Only 127.0.0.1, only with the launcher's random token. It knows nothing about the dashboard's database.
import { spawn } from 'node:child_process'
import http from 'node:http'
import { afterBridgeState, remoteLink } from '../shared/remoteLink.ts'

const PORT = Number(process.env.OBSERVER_DESK_HOST_PORT) || 4316
const TOKEN = process.env.OBSERVER_DESK_HOST_TOKEN
if (!TOKEN) { console.error('[desk-host] OBSERVER_DESK_HOST_TOKEN is not set'); process.exit(1) }
const say = msg => console.log(`[desk-host] ${msg}`)

/** id → { id, child, pid, cwd, started, exited, code, error, stderr, init, initId, initResponse, open: Map, rc: Map (remote_control request id → enabled), link, queued: Map (uuid → our message Claude has not taken in yet), endedAt } */
const chats = new Map()
let stream = null
const waiting = [] // events while no server listens
const MAX_WAITING = 20000

function emit(ev) {
  if (stream && !stream.writableEnded && !stream.destroyed) { stream.write(`${JSON.stringify(ev)}\n`); return }
  // Live text (partial deltas) is only for watching: not kept while nobody watches.
  if (ev.t === 'out' && ev.line.startsWith('{"type":"stream_event"')) return
  waiting.push(ev)
  if (waiting.length > MAX_WAITING) waiting.shift()
}

// Lines worth remembering for a server that starts later: Claude's init line, its answer to `initialize`, and the
// permission requests (can_use_tool) not yet answered, the Remote Control link and its state while it is on, and our messages Claude has not taken in yet.
function track(c, line) {
  if (line.startsWith('{"type":"stream_event"') || line.length > 2_000_000) return
  let m
  try { m = JSON.parse(line) } catch { return }
  if (m.type === 'system' && m.subtype === 'init') c.init = line
  else if (m.type === 'control_request' && m.request?.subtype === 'can_use_tool') c.open.set(m.request_id, line)
  else if (m.type === 'control_response' && m.response?.request_id === c.initId) c.initResponse = line
  else if (m.type === 'command_lifecycle') { if (m.state !== 'queued') c.queued.delete(m.command_uuid) }
  else if (m.type === 'system' && m.subtype === 'bridge_state') c.link = afterBridgeState(c.link, m)
  else if (m.type === 'control_cancel_request') c.open.delete(m.request_id) // answered elsewhere (Remote Control)
  else if (m.type === 'control_response' && c.rc.has(m.response?.request_id)) {
    const on = c.rc.get(m.response.request_id)
    c.rc.delete(m.response.request_id)
    if (m.response.subtype === 'success') c.link = on ? remoteLink(m.response.response) : null
  }
}
function tracked(c, data) {
  for (const line of String(data).split('\n')) {
    if (!line.includes('"control_') && !line.startsWith('{"uuid":')) continue
    try {
      const m = JSON.parse(line)
      if (m.type === 'user' && m.uuid) c.queued.set(m.uuid, { ts: Date.now(), line })
      if (m.type === 'control_response') c.open.delete(m.response?.request_id)
      if (m.type === 'control_request' && m.request?.subtype === 'initialize') c.initId = m.request_id
      if (m.type === 'control_request' && m.request?.subtype === 'remote_control') c.rc.set(m.request_id, m.request.enabled === true)
    } catch {}
  }
}

// Crewdeck's own secrets are not for the chats (same list: server/utils/childEnv.ts).
const chatEnv = { ...process.env }
for (const k of Object.keys(chatEnv)) if (/^OBSERVER_(TOKEN|DASHBOARD_KEY|DESK_HOST.*|LAUNCHER_PID)$/i.test(k)) delete chatEnv[k]

function start({ id, exe, args, cwd, env }) {
  if (typeof id !== 'string' || !/^[\w-]{1,80}$/.test(id)) throw Object.assign(new Error('Bad id'), { status: 400 })
  if (chats.get(id) && !chats.get(id).exited) throw Object.assign(new Error('This chat is already running'), { status: 409 })
  // Only Claude Code, by its full path on Windows and never through a shell (cmd.exe would look in the project folder first).
  const ok = typeof exe === 'string' && (process.platform === 'win32' ? /^[a-z]:[\\/].*[\\/]claude\.exe$/i : /(^|\/)claude$/).test(exe)
  if (!ok || !Array.isArray(args) || args.some(a => typeof a !== 'string')) throw Object.assign(new Error('Only Claude Code can be started'), { status: 400 })
  const child = spawn(exe, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...chatEnv, ...env } })
  const c = { id, child, pid: child.pid ?? null, cwd, started: false, exited: false, code: null, error: null, stderr: '', init: null, initId: null, initResponse: null, open: new Map(), rc: new Map(), link: null, queued: new Map(), endedAt: 0 }
  chats.set(id, c)
  child.stdin.on('error', () => {})
  let buf = ''
  child.stdout.on('data', (chunk) => {
    c.started = true
    buf += chunk
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!line) continue
      track(c, line)
      emit({ id, t: 'out', line })
    }
  })
  child.stderr.on('data', (chunk) => {
    c.stderr = (c.stderr + chunk).slice(-2000)
    emit({ id, t: 'err', data: String(chunk) })
  })
  const ended = (code, err) => {
    if (c.exited) return
    Object.assign(c, { exited: true, code, error: err?.message ?? null, endedAt: Date.now() })
    c.open.clear()
    emit(err ? { id, t: 'error', message: err.message } : { id, t: 'exit', code })
  }
  child.on('error', err => ended(null, err))
  child.on('exit', code => ended(code))
  return { pid: c.pid }
}

function killTree(c) {
  if (c.exited || !c.child.pid) return
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(c.child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  else c.child.kill()
}
const chat = (id) => {
  const c = chats.get(String(id))
  if (!c) throw Object.assign(new Error('No such chat'), { status: 404 })
  return c
}

const server = http.createServer(async (req, res) => {
  const host = String(req.headers.host ?? '').replace(/:\d+$/, '')
  if (!['127.0.0.1', 'localhost'].includes(host) || req.headers['x-desk-token'] !== TOKEN) { res.writeHead(403).end(); return }
  const url = new URL(req.url, 'http://x')
  const reply = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body ?? {})) }
  try {
    if (req.method === 'GET' && url.pathname === '/health') return reply(200, { ok: true, chats: [...chats.values()].filter(c => !c.exited).length })
    if (req.method === 'GET' && url.pathname === '/chats') {
      // Ended chats are listed for an hour, so a server that was down when they ended can settle them.
      for (const [id, c] of chats) if (c.exited && Date.now() - c.endedAt > 3_600_000) chats.delete(id)
      return reply(200, [...chats.values()].map(c => ({
        id: c.id, pid: c.pid, cwd: c.cwd, started: c.started, exited: c.exited, code: c.code, error: c.error,
        stderr: c.stderr, init: c.init, initId: c.initId, initResponse: c.initResponse, open: [...c.open.values()], link: c.exited ? null : c.link, remote: c.exited || c.link?.lost ? null : c.link?.url ?? null, queued: c.exited ? [] : [...c.queued.values()],
      })))
    }
    if (req.method === 'GET' && url.pathname === '/events') {
      // One listener: a new server replaces the old stream.
      if (stream && !stream.writableEnded) stream.end()
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
      stream = res
      while (waiting.length) res.write(`${JSON.stringify(waiting.shift())}\n`)
      const ping = setInterval(() => res.write('{"t":"ping"}\n'), 15_000)
      req.on('close', () => { clearInterval(ping); if (stream === res) stream = null })
      return
    }
    if (req.method !== 'POST') return reply(404, { error: 'Not found' })
    let raw = ''
    for await (const chunk of req) { raw += chunk; if (raw.length > 50_000_000) throw Object.assign(new Error('Too large'), { status: 413 }) }
    const body = raw ? JSON.parse(raw) : {}
    if (url.pathname === '/spawn') return reply(200, start(body))
    if (url.pathname === '/write') {
      const c = chat(body.id)
      if (!c.exited) { tracked(c, body.data); c.child.stdin.write(String(body.data)) }
      return reply(200, { ok: !c.exited })
    }
    if (url.pathname === '/end') { const c = chat(body.id); if (!c.exited) c.child.stdin.end(); return reply(200, {}) }
    if (url.pathname === '/kill') { killTree(chat(body.id)); return reply(200, {}) }
    return reply(404, { error: 'Not found' })
  } catch (err) {
    reply(err.status ?? 500, { error: err.message })
  }
})
server.listen(PORT, '127.0.0.1', () => say(`chat host on 127.0.0.1:${PORT}`))

// Ends with the launcher: if it is gone (killed), stop the chats too instead of lingering on the port.
const shutdown = () => { for (const c of chats.values()) killTree(c); setTimeout(() => process.exit(0), 300) }
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
const parent = Number(process.env.OBSERVER_LAUNCHER_PID) || 0
if (parent) setInterval(() => { try { process.kill(parent, 0) } catch { say('launcher gone: stopping'); shutdown() } }, 5000)
