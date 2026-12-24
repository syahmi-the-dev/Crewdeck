// Settings → "Rebuild and restart": builds the app beside the running one (into .output-next; the running server locks
// .output), then exits with code 75. The launcher (scripts/desk.mjs) swaps the new build in and starts the server again,
// about 2 s offline. New Chats keep running on the chat host meanwhile. Only under the launcher (OBSERVER_LAUNCHER).
import { spawn } from 'node:child_process'

export const RESTART_CODE = 75
type State = { state: 'idle' | 'building' | 'restarting' | 'failed', since: number, error: string | null, log: string }
const s: State = { state: 'idle', since: 0, error: null, log: '' }

export function restartState() {
  return { available: !!process.env.OBSERVER_LAUNCHER, hostChats: usesHost(), ...s, log: s.log.slice(-4000) }
}

export function rebuildAndRestart() {
  if (!process.env.OBSERVER_LAUNCHER) throw createError({ statusCode: 409, statusMessage: 'Not started with Crewdeck’s own launcher (start.cmd or start.command): restart it yourself' })
  if (s.state === 'building' || s.state === 'restarting') return restartState()
  Object.assign(s, { state: 'building', since: Date.now(), error: null, log: '' })
  const child = spawn('npx nuxt build', {
    cwd: process.cwd(), shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, OBSERVER_BUILD_DIR: '.output-next', PORT: '', HOST: '' },
  })
  const add = (d: Buffer) => { s.log = (s.log + d).slice(-20000) }
  child.stdout.on('data', add)
  child.stderr.on('data', add)
  child.on('error', (err) => { Object.assign(s, { state: 'failed', error: err.message }) })
  child.on('exit', (code) => {
    if (code !== 0) return Object.assign(s, { state: 'failed', error: `The build failed (exit code ${code}). The running app is unchanged.` })
    Object.assign(s, { state: 'restarting', since: Date.now() })
    setTimeout(() => process.exit(RESTART_CODE), 500) // let the browser see "restarting" first
  })
  return restartState()
}
