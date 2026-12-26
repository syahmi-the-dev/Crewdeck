// Settings → "Rebuild and restart": builds the app beside the running one (into .output-next; the running server locks
// .output), then exits with code 75. The launcher (scripts/desk.mjs) swaps the new build in and starts the server again,
// about 2 s offline. New Chats keep running on the chat host meanwhile. Only under the launcher (OBSERVER_LAUNCHER).
// Settings → Updates → Update does the same after getting the new version (scripts/setup.mjs update --in-app).
import { spawn } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ServerState } from '#shared/types'

export const RESTART_CODE = 75
const startedAt = Date.now()
const s: Pick<ServerState, 'kind' | 'state' | 'since' | 'error' | 'log'> = { kind: 'rebuild', state: 'idle', since: 0, error: null, log: '' }

export function restartState(): ServerState {
  return { available: !!process.env.OBSERVER_LAUNCHER, bundle: !!bundleInfo(), autoUpdate: autoUpdatePossible(), updated: justUpdated(), startedAt, hostChats: usesHost(), relaunch: launcherChanged(), reinstall: oldHook() ? (process.platform === 'win32' ? 'install.cmd' : 'install.command') : null, ...s, log: s.log.replace(/\x1b\[[0-9;]*m/g, '').slice(-4000), update: updateState() }
}

/** The launcher and the chat host keep running through a restart: did their files change since they started? */
function launcherChanged() {
  const started = Number(process.env.OBSERVER_LAUNCHER)
  // A release bundle's update may bring another Node.js too (scripts/setup.mjs updateRelease).
  return !!started && [...['desk.mjs', 'deskHost.mjs', 'paths.mjs', 'tray.mjs', 'tray.ps1'].map(f => `scripts/${f}`), 'runtime/node.exe', 'runtime/bin/node'].some((f) => {
    try { return statSync(f).mtimeMs > started } catch { return false }
  })
}

/** Is the installed Claude Code hook another version than ours? Update renews it; a git pull by hand, or a window closed during an
 *  update, does not. The hook of another copy (its own port) is not ours to judge. Git may have changed the line ends. */
export function oldHook(root = process.cwd(), home = homedir(), port = process.env.OBSERVER_PORT || '4317') {
  const read = (...path: string[]) => { try { return readFileSync(join(...path), 'utf8').replace(/\r/g, '') } catch { return null } }
  const ours = read(root, 'hooks', 'hook.mjs')
  const reportsTo = /127\.0\.0\.1:(\d+)/.exec(read(home, '.the-observer', 'config.json') ?? '')?.[1]
  return ours !== null && (!reportsTo || reportsTo === port) && read(home, '.the-observer', 'hook.mjs') !== ours
}

export function requireLauncher() {
  if (!process.env.OBSERVER_LAUNCHER) throw createError({ statusCode: 409, statusMessage: 'Not started with Crewdeck’s own launcher (start.cmd or start.command): restart it yourself' })
}

export function rebuildAndRestart() {
  requireLauncher()
  if (bundleInfo()) throw createError({ statusCode: 409, statusMessage: 'This copy was installed from a release: it has no source code to build.' })
  return runThenRestart('rebuild', 'npx nuxt build', childEnv({ OBSERVER_BUILD_DIR: '.output-next', PORT: '', HOST: '' }))
}

/** `commit` comes from readUpdate(), never from the page. */
export function installAndRestart(commit: string) {
  const env: NodeJS.ProcessEnv = childEnv({ PORT: '', HOST: '' })
  delete env.NODE_ENV // "production" would make npm leave packages out
  delete env.OBSERVER_PORT // set, it makes hooks/install.mjs take the hook over from another copy
  return runThenRestart('update', `node scripts/setup.mjs update --in-app=${commit}`, env)
}

/** A release bundle's update. `version` comes from readUpdate() (x.y.z), never from the page; no `node` on the PATH is
 *  needed: the bundle's own Node.js runs it. */
export function installReleaseAndRestart(version: string) {
  if (!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)) throw createError({ statusCode: 409, statusMessage: 'There is no newer version. Check again first.' })
  const env: NodeJS.ProcessEnv = childEnv({ PORT: '', HOST: '' })
  delete env.OBSERVER_PORT // set, it makes hooks/install.mjs take the hook over from another copy
  return runThenRestart('update', `"${process.execPath}" scripts/setup.mjs update --release=${version}`, env)
}

function runThenRestart(kind: ServerState['kind'], command: string, env: NodeJS.ProcessEnv) {
  if (s.state === 'building' || s.state === 'restarting') return restartState()
  Object.assign(s, { kind, state: 'building', since: Date.now(), error: null, log: '' })
  const child = spawn(command, {
    cwd: process.cwd(), shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env,
  })
  const add = (d: Buffer) => { s.log = (s.log + d).slice(-20000) }
  child.stdout.on('data', add)
  child.stderr.on('data', add)
  child.on('error', (err) => { Object.assign(s, { state: 'failed', error: err.message }) })
  child.on('exit', (code) => {
    if (code !== 0) return Object.assign(s, { state: 'failed', error: `The ${kind === 'update' ? 'update' : 'build'} failed (exit code ${code}). The running app is unchanged.` })
    Object.assign(s, { state: 'restarting', since: Date.now() })
    setTimeout(() => process.exit(RESTART_CODE), 500) // let the browser see "restarting" first
  })
  return restartState()
}
