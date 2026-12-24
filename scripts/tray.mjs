// Windows only: the icon beside the clock (tray.ps1). It only looks: every few seconds the launcher asks its own server how
// many chats need you (GET /api/tray) and passes a change on. Without PowerShell, or when it is blocked, there is no icon.
import { spawn } from 'node:child_process'
import { join } from 'node:path'

/** `windowPid`: the browser process of Crewdeck's window. `ask`: resolves to what /api/tray answers. */
export function startTray(windowPid, ask, { every = 3000, stdio = ['pipe', 'ignore', 'ignore'], env = process.env } = {}) {
  const dir = import.meta.dirname
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', join(dir, 'tray.ps1'),
    '-Window', String(windowPid), '-Icon', join(dir, '..', 'public', 'crewdeck.ico')], { stdio, env, windowsHide: true })
  let last = ''
  const timer = setInterval(async () => {
    const text = JSON.stringify(await ask().catch(() => null)) // no answer (the server restarts): keep what is shown
    if (text === 'null' || text === last) return
    last = text
    p.stdin.write(`${text}\n`)
  }, every)
  p.on('error', () => clearInterval(timer)).on('exit', () => clearInterval(timer))
  p.stdin.on('error', () => {})
  return p
}
