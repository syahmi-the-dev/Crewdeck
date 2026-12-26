// The Linux programs Crewdeck uses (desktop Linux with a freedesktop session: GNOME, KDE, Xfce, …): `xdg-open` (links,
// files, folders), `notify-send` (notifications), `zenity` or `kdialog` (folder dialog), and the first terminal and IDE
// found on the PATH. Never through a shell: every value is one argument of its own. Not yet run on a real Linux desktop
// (docs/explanation/history.md).
import { execFile, spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { delimiter, join } from 'node:path'

export const isLinux = process.platform === 'linux'

/** Full path of a program on the PATH, or null. */
export function onLinuxPath(name: string): string | null {
  for (const dir of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    const p = join(dir, name)
    try { accessSync(p, constants.X_OK); return p } catch {}
  }
  return null
}

function run(command: string, args: string[], timeout = 15_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout, env: childEnv() }, (err, stdout, stderr) => {
      // zenity and kdialog answer "cancelled" with exit code 1 and no output.
      if (err && (err as NodeJS.ErrnoException & { code?: unknown }).code === 1 && !stdout.trim()) return resolve('')
      if (err) return reject(new Error(stderr.trim() || err.message))
      resolve(stdout.trim())
    })
  })
}

/** Starts a program detached from the server; resolves once it runs. */
export function linuxLaunch(command: string, args: string[], cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: childEnv(), detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve() })
  })
}

/** A link, file or folder in its default app. */
export async function xdgOpen(target: string): Promise<void> {
  if (!onLinuxPath('xdg-open')) throw createError({ statusCode: 501, statusMessage: 'xdg-open was not found: install xdg-utils' })
  await linuxLaunch('xdg-open', [target])
}

/** A desktop notification. "--" ends notify-send's options, so a text that starts with "-" stays a text. */
export function notifySend(title: string, body: string): Promise<boolean> {
  if (!onLinuxPath('notify-send')) return Promise.resolve(false)
  return run('notify-send', ['--app-name=Crewdeck', '--', title, body]).then(() => true, () => false)
}

/** The folder dialog of zenity (GNOME and most others) or kdialog (KDE). null: cancelled. */
export async function linuxPickFolder(from: string): Promise<string | null> {
  const start = from ? `${from.replace(/\/+$/, '')}/` : ''
  if (onLinuxPath('zenity')) return (await run('zenity', ['--file-selection', '--directory', '--title=Choose a folder', ...(start ? [`--filename=${start}`] : [])], 10 * 60_000)) || null
  if (onLinuxPath('kdialog')) return (await run('kdialog', ['--getexistingdirectory', start || process.env.HOME || '/', '--title', 'Choose a folder'], 10 * 60_000)) || null
  throw createError({ statusCode: 501, statusMessage: 'No folder dialog found (zenity or kdialog): type the path' })
}

// Terminals, tried in order. `dir`: how it is told the folder (besides the working directory); `run`: what comes before
// the command it should run.
const TERMINALS: { name: string, dir: (d: string) => string[], run: string[] }[] = [
  { name: 'gnome-terminal', dir: d => [`--working-directory=${d}`], run: ['--'] },
  { name: 'konsole', dir: d => ['--workdir', d], run: ['-e'] },
  { name: 'xfce4-terminal', dir: d => [`--working-directory=${d}`], run: ['-x'] },
  { name: 'kitty', dir: d => ['--directory', d], run: [] },
  { name: 'alacritty', dir: d => ['--working-directory', d], run: ['-e'] },
  { name: 'wezterm', dir: d => ['start', '--cwd', d], run: ['--'] },
  { name: 'x-terminal-emulator', dir: () => [], run: ['-e'] },
]

/** A terminal in `folder`; with `command`, running it there. Resolves to the terminal's name. */
export async function linuxTerminal(folder: string, command?: string[]): Promise<string> {
  for (const t of TERMINALS) {
    const exe = onLinuxPath(t.name)
    if (!exe) continue
    await linuxLaunch(exe, [...t.dir(folder), ...(command ? [...t.run, ...command] : [])], folder)
    return t.name
  }
  throw createError({ statusCode: 422, statusMessage: 'No terminal found (looked for GNOME Terminal, Konsole, Xfce Terminal, kitty, Alacritty, WezTerm)' })
}

// IDE command-line launchers on the PATH, VS Code style: "." with the folder as the working directory opens it.
const IDES = [
  { name: 'Antigravity IDE', source: 'Antigravity', cli: ['antigravity-ide', 'antigravity'] },
  { name: 'VS Code', source: 'VS Code', cli: ['code'] },
  { name: 'Cursor', source: 'Cursor', cli: ['cursor'] },
]
export async function linuxIde(folder: string, source: string): Promise<string> {
  for (const ide of [...IDES].sort((a, b) => Number(b.source === source) - Number(a.source === source))) {
    const exe = ide.cli.map(onLinuxPath).find(Boolean)
    if (!exe) continue
    await linuxLaunch(exe, ['.'], folder)
    return ide.name
  }
  throw createError({ statusCode: 422, statusMessage: 'No IDE found on the PATH (looked for antigravity, code and cursor)' })
}
