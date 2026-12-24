// Where Crewdeck keeps its data and finds a browser for its window, per system. Shared by the launcher and the setup.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** The folder that holds the per-user app folders ("the-observer" inside it is ours). */
export function localBase(env = process.env) {
  if (process.platform === 'win32') return env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support')
  return env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
}

/** A Chromium browser that can show a page as an app window (--app). Undefined: none found. */
export function appBrowser() {
  if (process.platform === 'win32') return ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => existsSync(p))
  if (process.platform !== 'darwin') return undefined
  return ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium']
    .flatMap(n => ['/Applications', join(homedir(), 'Applications')].map(dir => `${dir}/${n}.app/Contents/MacOS/${n}`))
    .find(p => existsSync(p))
}
