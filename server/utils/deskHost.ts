// The server's side of the chat host (scripts/deskHost.mjs). Started by the launcher, the host runs New Chats' Claude
// Code processes, so they outlive a server restart. Here a chat on the host looks like a local child process to the
// Desk driver (desk.ts): `HostChild` has the same stdin / stdout / stderr / exit surface. Without the launcher's
// OBSERVER_DESK_HOST (a bare server, the tests) the driver starts Claude Code itself, as before.
import { EventEmitter } from 'node:events'
import type { RemoteLink } from '#shared/remoteLink'

const BASE = process.env.OBSERVER_DESK_HOST || ''
const TOKEN = process.env.OBSERVER_DESK_HOST_TOKEN || ''
export const usesHost = () => !!(BASE && TOKEN)

async function call<T = any>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(BASE + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-desk-token': TOKEN, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || `Chat host: ${r.status}`)
  return j as T
}

const children = new Map<string, HostChild>()

/** One chat's Claude Code process on the host. Writes go out in order, one after another. */
export class HostChild extends EventEmitter {
  pid: number | undefined
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  stdin: { write: (s: string) => boolean, end: () => void, on: (...a: unknown[]) => void }
  private queue: Promise<unknown> = Promise.resolve()
  constructor(readonly id: string, pid?: number) {
    super()
    this.pid = pid
    this.stdin = {
      write: (s) => { this.send('/write', { id, data: s }); return true },
      end: () => this.send('/end', { id }),
      on: () => {},
    }
    children.set(id, this)
  }
  private send(path: string, body: unknown, after?: (r: any) => void) {
    this.queue = this.queue.then(() => call(path, body).then(after), (err) => { console.error('[desk-host]', path, (err as Error).message) })
  }
  start(spec: { exe: string, args: string[], cwd: string, env: Record<string, string> }) {
    this.queue = call<{ pid: number }>('/spawn', { id: this.id, ...spec })
      .then((r) => { this.pid = r.pid })
      .catch((err) => { this.emit('error', err) })
  }
  kill() { this.send('/kill', { id: this.id }); return true }
}

export interface HostChat {
  id: string, pid: number | null, cwd: string, started: boolean, exited: boolean, code: number | null, error: string | null,
  stderr: string, init: string | null, initId: string | null, initResponse: string | null, open: string[]
  /** Remote Control session link while it is on (hosts from before 2026-12-20 leave it out). */
  remote?: string | null
  /** The same with the state of its connection (hosts from before 2026-12-26 leave it out). */
  link?: RemoteLink | null
  /** Messages Claude has not taken in yet (hosts from before 2026-12-25 leave it out). */
  queued?: { ts: number, line: string }[]
}
/** What runs on the host now (and what ended while no server listened). */
export const hostChats = () => call<HostChat[]>('/chats')

/** The host's event stream: each chat's output lines, stderr and exit go to its HostChild. Reconnects when cut. */
export function listenHost() {
  let buf = ''
  const route = (line: string) => {
    let ev: any
    try { ev = JSON.parse(line) } catch { return }
    const c = ev.id ? children.get(ev.id) : undefined
    if (!c) return
    if (ev.t === 'out') c.stdout.emit('data', `${ev.line}\n`)
    else if (ev.t === 'err') c.stderr.emit('data', ev.data)
    else if (ev.t === 'exit') { children.delete(c.id); c.emit('exit', ev.code) }
    else if (ev.t === 'error') { children.delete(c.id); c.emit('error', new Error(ev.message)) }
  }
  fetch(`${BASE}/events`, { headers: { 'x-desk-token': TOKEN } }).then(async (r) => {
    if (!r.ok || !r.body) throw new Error(`Chat host: ${r.status}`)
    const decoder = new TextDecoder()
    for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
      buf += decoder.decode(chunk, { stream: true })
      let i
      while ((i = buf.indexOf('\n')) >= 0) { route(buf.slice(0, i)); buf = buf.slice(i + 1) }
    }
    throw new Error('stream ended')
  }).catch((err) => {
    console.error('[desk-host] event stream:', (err as Error).message, '· reconnecting')
    setTimeout(listenHost, 1000)
  })
}
