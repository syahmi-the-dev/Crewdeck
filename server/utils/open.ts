// "Jump to session" (session panel ⋯ menu): open the session's folder in the IDE or a terminal on this machine, or
// resume an ended session in a terminal. Nothing typed in the browser reaches a command line: the folder comes from the
// DB and goes in as the process cwd (IDE, Command Prompt) or as one argv entry of wt.exe (no shell); the session id is
// checked against a strict pattern first.
import { spawn, spawnSync, type SpawnOptions } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

// IDE launchers, tried in order: the session's own IDE first (`source`), then the first whose CLI exists. Each is a VS Code-style CLI: "." with the folder as
// the working directory opens that folder's window, or focuses it when it is already open.
// Add another IDE's CLI here (name + full path of its launcher); PRs welcome.
const inPrograms = (...parts: string[]) => [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'), process.env.ProgramFiles]
  .flatMap(dir => dir ? [join(dir, ...parts)] : [])
const IDE_LAUNCHERS: { name: string, source: string, paths: () => string[] }[] = [
  { name: 'Antigravity IDE', source: 'Antigravity', paths: () => inPrograms('Antigravity IDE', 'bin', 'antigravity-ide.cmd') },
  { name: 'VS Code', source: 'VS Code', paths: () => inPrograms('Microsoft VS Code', 'bin', 'code.cmd') },
  { name: 'Cursor', source: 'Cursor', paths: () => inPrograms('cursor', 'resources', 'app', 'bin', 'cursor.cmd') },
]
const ownFirst = <T extends { source: string }>(list: T[], source: string) => [...list].sort((a, b) => Number(b.source === source) - Number(a.source === source))

const SESSION_ID_RE = /^[0-9a-f-]{36}$/i
// Without Windows Terminal: Start-Process gives the Command Prompt a console of its own; folder and id arrive as env vars.
const CMD_FALLBACK = Buffer.from(
  "$a = if ($env:OBSERVER_OPEN_ID) { '/k \"\"' + $env:OBSERVER_OPEN_EXE + '\" --resume ' + $env:OBSERVER_OPEN_ID + '\"' } else { '/k' }\n"
  + 'Start-Process cmd.exe -WorkingDirectory $env:OBSERVER_OPEN_DIR -ArgumentList $a', 'utf16le').toString('base64')

function onPath(name: string): boolean {
  return spawnSync('where.exe', [name], { stdio: 'ignore', windowsHide: true }).status === 0
}

/** Starts a program detached from the server; resolves once it is running, rejects when it can't start. */
function launch(command: string, args: string[], opts: SpawnOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...opts, env: childEnv(opts.env), detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve() })
  })
}

/** A web address in the default browser. `href` is a URL's own .href: percent-encoded, no spaces or quotes. */
export async function openInBrowser(href: string): Promise<void> {
  if (isMac) return void await macOpen([href])
  if (isLinux) return xdgOpen(href)
  // explorer.exe splits its argument at commas.
  await launch('explorer.exe', [href.replaceAll(',', '%2C')], {})
}

// macOS app names (`open -a`), tried like IDE_LAUNCHERS.
const MAC_IDES = [
  { name: 'Antigravity IDE', source: 'Antigravity' }, { name: 'Antigravity', source: 'Antigravity' },
  { name: 'Visual Studio Code', source: 'VS Code' }, { name: 'Cursor', source: 'Cursor' },
]

async function openIde(folder: string, source: string): Promise<string> {
  if (isLinux) return linuxIde(folder, source)
  if (isMac) {
    for (const { name } of ownFirst(MAC_IDES, source)) if (await macOpen(['-a', name, folder]).then(() => true, () => false)) return name
    throw createError({ statusCode: 422, statusMessage: 'No IDE found in Applications (looked for Antigravity, VS Code and Cursor)' })
  }
  for (const ide of ownFirst(IDE_LAUNCHERS, source)) {
    const cli = ide.paths().find(path => existsSync(path) && !path.includes('"'))
    if (!cli) continue
    // A .cmd launcher needs cmd.exe; its path is ours (from the environment), the folder is only the cwd.
    await launch(`"${cli}" .`, [], { cwd: folder, shell: true, windowsHide: true })
    return ide.name
  }
  throw createError({ statusCode: 422, statusMessage: 'No IDE found (looked for Antigravity IDE, VS Code and Cursor in their usual folders)' })
}

async function openTerminal(folder: string, resumeId?: string): Promise<string> {
  if (isLinux) return linuxTerminal(folder, resumeId ? [claudeExe(), '--resume', resumeId] : undefined)
  if (isMac) {
    // The folder and id are arguments of the script, and AppleScript quotes the folder for the shell.
    if (resumeId) await osascript(['on run argv', 'tell application "Terminal"', 'activate', 'do script "cd " & quoted form of (item 1 of argv) & " && claude --resume " & quoted form of (item 2 of argv)', 'end tell', 'end run'], [folder, resumeId], 60_000) // macOS may first ask to allow this
    else await macOpen(['-a', 'Terminal', folder])
    return 'Terminal'
  }
  const claude = resumeId ? claudeExe() : ''
  if (claude && !existsSync(claude)) throw createError({ statusCode: 422, statusMessage: 'Claude Code was not found on this computer' })
  if (onPath('wt.exe')) {
    // wt splits its command line at ";" (one command per tab/pane), so such a folder can't go in as an argument.
    if (folder.includes(';')) throw createError({ statusCode: 422, statusMessage: 'Windows Terminal cannot open a folder whose path contains ";"' })
    // A new tab in the last-used window. Resume runs claude through cmd /k, so the tab stays open if it fails; by its full
    // path, because cmd.exe looks for a bare name in the project folder first.
    const args = ['-w', '0', 'nt', '-d', folder]
    if (resumeId) args.push('cmd.exe', '/k', claude, '--resume', resumeId)
    await launch('wt.exe', args, { windowsHide: false })
    return 'Windows Terminal'
  }
  await launch('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', CMD_FALLBACK], {
    windowsHide: true, env: { OBSERVER_OPEN_DIR: folder, OBSERVER_OPEN_ID: resumeId ?? '', OBSERVER_OPEN_EXE: claude },
  })
  return 'Command Prompt'
}

/** Opens the session's folder in the IDE or a terminal, or resumes the ended session in a terminal. */
export async function openSessionOnHost(id: string, target: unknown): Promise<{ ok: true, opened: string }> {
  if (target !== 'ide' && target !== 'terminal' && target !== 'resume') throw createError({ statusCode: 400, statusMessage: 'target must be ide, terminal or resume' })
  if (process.platform !== 'win32' && !isMac && !isLinux) throw createError({ statusCode: 501, statusMessage: 'Opening the session works on Windows, macOS and Linux only' })
  const s = useDb().prepare('SELECT s.status, s.source, COALESCE(s.cwd, p.root_path) AS root_path FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?')
    .get(id) as { status: string, source: string | null, root_path: string } | undefined
  if (!s) throw createError({ statusCode: 404, statusMessage: 'Session not found' })
  const folder = s.root_path
  // A local drive path only: cmd.exe can't run in a UNC folder, and network paths would send Windows credentials.
  if (!(isMac || isLinux ? /^\/(?!\/)/ : /^[a-z]:[\\/]/i).test(folder ?? '')) throw createError({ statusCode: 422, statusMessage: `Only folders on a local drive can be opened: ${folder}` })
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw createError({ statusCode: 400, statusMessage: `Folder not found: ${folder}` })

  if (target === 'ide') return { ok: true, opened: await openIde(folder, s.source ?? '') }
  if (target === 'terminal') return { ok: true, opened: await openTerminal(folder) }
  if (s.status !== 'ended' || deskView(id)?.alive) {
    throw createError({ statusCode: 409, statusMessage: 'Only an ended session can be resumed here: one still open (even idle) would get a second Claude Code client' })
  }
  if (!SESSION_ID_RE.test(id)) throw createError({ statusCode: 400, statusMessage: 'This session id cannot be resumed from here' })
  return { ok: true, opened: await openTerminal(folder, id) }
}
