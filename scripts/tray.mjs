// Windows only: the icon beside the clock (tray.ps1). What it shows comes from the server (server/plugins/tray.ts) through the
// launcher. Without PowerShell, or when it is blocked, there is no icon.
import { spawn } from 'node:child_process'
import { join } from 'node:path'

/** `windowPid`: the browser process of Crewdeck's window. */
export function startTray(windowPid, { stdio = ['pipe', 'ignore', 'ignore'], env = process.env } = {}) {
  const dir = import.meta.dirname
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', join(dir, 'tray.ps1'),
    '-Window', String(windowPid), '-Icon', join(dir, '..', 'public', 'crewdeck.ico')], { stdio, env, windowsHide: true })
  child.on('error', () => {})
  child.stdin?.on('error', () => {})
  return { child, show: what => { if (child.stdin?.writable) child.stdin.write(`${JSON.stringify(what)}\n`) } }
}
