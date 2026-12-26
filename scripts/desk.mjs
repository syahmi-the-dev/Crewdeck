#!/usr/bin/env node
// Crewdeck launcher (start.cmd on Windows, start.command and Crewdeck.app on macOS run this): builds the app if needed, starts the chat host (scripts/deskHost.mjs:
// it runs New Chats' Claude Code processes) and the server on this machine (127.0.0.1, the port the hook posts to),
// and opens it in its own app window (Edge on Windows; Chrome, Edge, Brave or Chromium on macOS). The server can restart on its own (Settings → Rebuild and restart: exit
// code 75 swaps in the build from .output-next) while the chats keep running on the host. Closing the window stops
// everything, every Claude Code chat it started too (macOS: quitting the window's browser does, Cmd+Q). Hook events sent while it is closed wait in the spool file.
//   node scripts/desk.mjs              start + window
//   node scripts/desk.mjs --no-window  start only (prints the URL; Ctrl+C stops)
//   node scripts/desk.mjs --build      rebuild first (it also rebuilds by itself when the source is newer than the build)
import { spawn, spawnSync } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appBrowser, localBase } from './paths.mjs'
import { startTray } from './tray.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const say = msg => console.log(`[desk] ${msg}`)
const mac = process.platform === 'darwin'
const startedAt = Date.now() // the server compares it with this file's change time: a newer one needs a full restart

// .env is written by hooks/install.mjs: the hook token (and port) the server must share with the hook.
const env = { ...process.env }
if (existsSync(join(root, '.env'))) {
  for (const line of readFileSync(join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line)
    if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^"|"$/g, '')
  }
}
if (!env.OBSERVER_TOKEN) {
  say(`Not installed yet: run ${process.platform === 'win32' ? 'install.cmd' : 'install.command'} first (it installs the hook and writes the token it shares with the server).`)
  process.exit(1)
}
const PORT = Number(env.OBSERVER_PORT) || 4317

const HOST_PORT = Number(env.OBSERVER_DESK_HOST_PORT) || PORT - 1
const url = `http://127.0.0.1:${PORT}/`
const local = localBase(env)
const profileDir = home => join(env.OBSERVER_DATA_DIR === join(home, 'data') ? home : env.OBSERVER_DATA_DIR, 'edge-profile')
/** macOS and Linux: closes a window an earlier start left open on this profile (its launcher was killed, or crashed).
 *  The browser would hand the new window to it and exit at once, which read as "Window closed" and stopped Crewdeck
 *  before anyone saw it. Only called once the port checks found no Crewdeck running, so no live window is touched. */
async function closeLeftWindow(profile) {
  if (process.platform === 'win32') return
  const flag = ` --user-data-dir=${profile} `
  const ps = spawnSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' }).stdout || ''
  const pids = ps.split('\n').map(l => /^\s*(\d+)\s(.*)$/.exec(l)).filter(m => m && ` ${m[2]} `.includes(flag) && !m[2].includes(' --type=')).map(m => Number(m[1]))
  if (!pids.length) return
  say('Closing the window an earlier start left open…')
  const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
  for (const pid of pids) try { process.kill(pid, 'SIGTERM') } catch {}
  for (let i = 0; i < 40 && pids.some(alive); i++) await new Promise(r => setTimeout(r, 125))
}
// The window: its own browser profile, so closing it ends the desk. A copy with its own data folder needs its own profile
// too: the browser hands a second window on one profile to the first and exits, which looks like "window closed" here.
const openWindow = async (home, key, opts) => {
  // Asked right before: another account's program may have taken the port, and the key never changes.
  const ticket = key && (await hello(key))?.ours && await fetch(`${url}api/ticket`, { method: 'POST', headers: { 'x-crewdeck-key': key } }).then(r => r.json()).then(r => r.ticket).catch(() => '')
  const page = ticket ? `${url}?ticket=${ticket}` : url
  const browser = appBrowser()
  const profile = profileDir(home)
  if (!browser) { if (mac) spawnSync('open', [page]); return }
  return spawn(browser, [`--app=${page}`, `--user-data-dir=${profile}`, '--window-size=1440,920', '--no-first-run', '--no-default-browser-check'], { stdio: 'ignore', ...opts })
}

// The key of the dashboard (server/utils/dashboardKey.ts): made once, kept beside the database. The window gets in with a
// ticket that works once, because a program's start command can be read by others.
const keyFile = () => join(env.OBSERVER_DATA_DIR, 'dashboard-key')
const readKey = () => { try { return readFileSync(keyFile(), 'utf8').trim() } catch { return '' } }
/** What answers on our port: { name, ours }. `ours`: it proved that it holds the key, so the key can be sent there. */
async function hello(key) {
  const nonce = randomBytes(16).toString('hex')
  const r = await fetch(`${url}api/hello?nonce=${nonce}`, { signal: AbortSignal.timeout(3000) }).then(r => r.json()).catch(() => null)
  return r && { name: r.name, ours: !!key && r.dashboard === createHmac('sha256', key).update(`dashboard:${nonce}`).digest('hex') }
}

// Crewdeck.app has no window of its own to stop it with: without a browser for one, run in Terminal instead.
if (mac && env.CREWDECK_APP && !appBrowser()) {
  spawnSync('open', ['-a', 'Terminal', join(root, 'start.command')])
  process.exit(0)
}

const isFree = port => new Promise((resolve) => {
  const s = createServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true)))
  s.listen(port, '127.0.0.1')
})
const dataDir = env.OBSERVER_DATA_DIR
env.OBSERVER_DATA_DIR ||= join(local, 'the-observer', 'data')
const running = await hello(readKey())
if (running?.name === 'Crewdeck') {
  say(`Crewdeck is already running on ${url}`)
  if (!args.includes('--no-window')) {
    const w = await openWindow(join(local, 'the-observer'), running.ours && readKey(), { detached: true })
    w?.unref()
  }
  process.exit(0)
}
if (!(await isFree(HOST_PORT))) {
  say(`Port ${HOST_PORT} (the chat host) is in use: is Crewdeck already running? Set OBSERVER_DESK_HOST_PORT to use another.`)
  process.exit(1)
}
if (!(await isFree(PORT))) {
  say(`Port ${PORT} is in use by another program. Set OBSERVER_PORT in .env to use another, then run the install file again.`)
  process.exit(1)
}

// Data (SQLite) and the window's Edge profile. Until 2026-12-20 the folder was "the-observer-desk": moved once, here,
// after the port checks (so no running copy holds it); if the move fails the old folder stays in use.
let home = join(local, 'the-observer')
const oldHome = join(local, 'the-observer-desk')
if (!existsSync(home) && existsSync(oldHome)) {
  try {
    renameSync(oldHome, home)
    say(`Moved the data folder to ${home}`)
  } catch (e) {
    home = oldHome
    say(`Could not move ${oldHome} (${e.code || e.message}); using it as it is.`)
  }
}
Object.assign(env, { NODE_ENV: 'production', HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1', NoDefaultCurrentDirectoryInExePath: '1', PORT: String(PORT), OBSERVER_DATA_DIR: dataDir || join(home, 'data') })
mkdirSync(env.OBSERVER_DATA_DIR, { recursive: true })
if (!/^[0-9a-f]{64}$/.test(readKey())) writeFileSync(keyFile(), randomBytes(32).toString('hex'), { mode: 0o600 })

// Newest change in the app's source, to tell whether the build is out of date.
function newest(path) {
  if (!existsSync(path)) return 0
  const st = statSync(path)
  if (!st.isDirectory()) return st.mtimeMs
  let t = 0
  for (const e of readdirSync(path)) if (e !== 'node_modules') t = Math.max(t, newest(join(path, e)))
  return t
}
const built = join(root, '.output', 'server', 'index.mjs')
const sourceAt = Math.max(...['app', 'server', 'shared', 'public', 'nuxt.config.ts', 'package-lock.json'].map(p => newest(join(root, p))))
const stale = existsSync(built) && sourceAt > statSync(built).mtimeMs
if (args.includes('--build') || !existsSync(built) || stale) {
  say(stale ? 'The code changed since the last build: building (about a minute)…' : 'Building (about a minute)…')
  // npm writes the second file last: missing or older means an install was cut short (window closed during an update).
  const at = f => existsSync(join(root, f)) ? statSync(join(root, f)).mtimeMs : 0
  if (at('package-lock.json') > at('node_modules/.package-lock.json') + 60_000) {
    say('Installing the packages first…')
    if (spawnSync('npm ci --no-audit --no-fund', { cwd: root, shell: true, stdio: 'inherit' }).status !== 0) {
      say('The packages were not installed: see the message above. Check the internet connection, then start again.')
      process.exit(1)
    }
  }
  const b = spawnSync('npx nuxt build', { cwd: root, shell: true, stdio: 'inherit' })
  if (b.status !== 0) process.exit(b.status ?? 1)
}

// The chat host first: New Chats run there, so they outlive a server restart.
const token = randomBytes(24).toString('hex')
const host = spawn(process.execPath, [join(root, 'scripts', 'deskHost.mjs')], {
  cwd: root, stdio: 'inherit',
  env: { ...env, OBSERVER_DESK_HOST_PORT: String(HOST_PORT), OBSERVER_DESK_HOST_TOKEN: token, OBSERVER_LAUNCHER_PID: String(process.pid) },
})
for (let i = 0; i < 40; i++) {
  try { if ((await fetch(`http://127.0.0.1:${HOST_PORT}/health`, { headers: { 'x-desk-token': token } })).ok) break } catch {}
  await new Promise(r => setTimeout(r, 250))
}
Object.assign(env, { OBSERVER_DESK_HOST: `http://127.0.0.1:${HOST_PORT}`, OBSERVER_DESK_HOST_TOKEN: token, OBSERVER_LAUNCHER: String(startedAt) })

const killTree = (p) => {
  if (!p || p.exitCode != null) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' })
  else p.kill()
}
let server
let tray // the icon beside the Windows clock, and what the server last said it shows (server/plugins/tray.ts)
let trayShows
let stopping = false
let win // the window; closed with the rest, or the next start finds it holding the profile (closeLeftWindow)
const stop = (code = 0) => {
  stopping = true
  killTree(win)
  killTree(server)
  killTree(host) // and every chat on it
  process.exit(code)
}
process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())
process.on('SIGHUP', () => stop()) // Terminal closed
host.on('exit', (code) => { if (!stopping) { say(`Chat host stopped${code ? ` (code ${code})` : ''}.`); stop(1) } })

// Settings → Rebuild and restart built into .output-next; with the server stopped, nothing locks .output any more.
function swapBuild() {
  const next = join(root, '.output-next')
  if (!existsSync(join(next, 'server', 'index.mjs'))) return
  const cur = join(root, '.output')
  const old = join(root, '.output-old')
  rmSync(old, { recursive: true, force: true })
  for (let i = 0; ; i++) {
    try { if (existsSync(cur)) renameSync(cur, old); break } catch (err) {
      if (i >= 20) throw err
      spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},250)']) // Windows may hold the old server's files a moment longer
    }
  }
  try { renameSync(next, cur) } catch (err) { if (existsSync(old)) renameSync(old, cur); throw err }
  rmSync(old, { recursive: true, force: true, maxRetries: 5 })
  say('Swapped in the new build.')
}
function startServer() {
  server = spawn(process.execPath, [join(root, '.output', 'server', 'index.mjs')], { cwd: root, env: { ...env, OBSERVER_DASHBOARD_KEY: readKey() }, stdio: ['inherit', 'inherit', 'inherit', 'ipc'] })
  server.on('message', (m) => { if (m?.tray) { trayShows = m.tray; tray?.show(trayShows) } })
  server.on('exit', (code) => {
    if (stopping) return
    if (code === 75) {
      say('Restarting the server (New Chats keep running)…')
      try { swapBuild() } catch (err) { say(`Could not swap in the new build (${err.message}): starting the current one.`) }
      return startServer()
    }
    say(`Server stopped${code ? ` (code ${code})` : ''}.`)
    stop(code || 0)
  })
}
startServer()

for (let i = 0; !(await hello(readKey()))?.ours; i++) {
  if (i >= 60) {
    say(`The server did not start on port ${PORT}, or another program answers there.`)
    stop(1)
  }
  await new Promise(r => setTimeout(r, 500))
}
say(`Crewdeck on ${url}`)
if (args.includes('--no-window')) await new Promise(() => {})

await closeLeftWindow(profileDir(home))
const opened = Date.now()
win = await openWindow(home, readKey())
if (!win) {
  say(`${mac ? 'No Chrome, Edge, Brave or Chromium for a window of its own: opened in your browser' : 'Edge not found: open the URL above in a browser'}. Ctrl+C stops.`)
  await new Promise(() => {})
}
win.on('exit', () => {
  // Gone at once: the browser handed the window to one already open on this profile (Windows, where an earlier window
  // is not looked for), not closed by the user. Stopping here would end Crewdeck before it was seen.
  if (Date.now() - opened < 4000) return say('The window opened in a browser window already running on its profile: closing it does not stop Crewdeck here. Ctrl+C does.')
  say('Window closed.'); stop()
})
if (process.platform === 'win32') {
  tray = startTray(win.pid)
  if (trayShows) tray.show(trayShows)
}
