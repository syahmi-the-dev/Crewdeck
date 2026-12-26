// Where Crewdeck keeps its data and finds a browser for its window, per system. Shared by the launcher and the setup.
import { accessSync, constants, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

/** The folder that holds the per-user app folders ("the-observer" inside it is ours). */
export function localBase(env = process.env) {
  if (process.platform === 'win32') return env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support')
  return env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
}

/** A Chromium browser that can show a page as an app window (--app). Undefined: none found. Windows: Edge; macOS: Chrome,
 *  Edge, Brave or Chromium in Applications; Linux: Chrome, Chromium, Edge or Brave on the PATH. */
export function appBrowser() {
  if (process.platform === 'win32') return ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => existsSync(p))
  if (process.platform === 'linux') {
    // Linux: on the PATH. Snap and Flatpak installs put a launcher there too (/snap/bin; Flatpak's exports/bin when added).
    const dirs = (process.env.PATH || '').split(delimiter).filter(Boolean)
    const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser', 'brave']
    for (const n of names) for (const d of dirs) { try { accessSync(join(d, n), constants.X_OK); return join(d, n) } catch {} }
    return undefined
  }
  if (process.platform !== 'darwin') return undefined
  return ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium']
    .flatMap(n => ['/Applications', join(homedir(), 'Applications')].map(dir => `${dir}/${n}.app/Contents/MacOS/${n}`))
    .find(p => existsSync(p))
}
