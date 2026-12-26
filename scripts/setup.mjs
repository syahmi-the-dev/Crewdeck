#!/usr/bin/env node
// Install, update and uninstall on Windows and macOS. The .cmd (Windows) and .command (macOS) files in the main folder
// run this; they only make sure Node.js is there first.
//   node scripts/setup.mjs install     packages, the Claude Code hook, the build, shortcuts. Safe to run again.
//   node scripts/setup.mjs update      git pull, then install. --in-app=<commit> is the dashboard's Update button
//                                      (server/utils/update.ts): goes to that commit while the app runs, builds into
//                                      .output-next, and puts the old version back when a step fails
//   node scripts/setup.mjs update --release=<x.y.z>   a release bundle's update (ADR 0041; the dashboard's Update button):
//                                      download from GitHub, check its SHA-256, swap the files in, the build as .output-next
//   node scripts/setup.mjs uninstall   hook and shortcuts; asks before deleting the history
//   node scripts/setup.mjs check-node  exit code 0 when this Node.js version can run Crewdeck
// Options: --no-shortcut; the others go to hooks/install.mjs (--stop, --no-stop).
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, openSync, closeSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { localBase } from './paths.mjs'
import { API, archiveName, getJson, releaseKeys, REPO, signedByUs, tarExe, trustedDownload, VERSION } from './release.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const [action, ...rest] = process.argv.slice(2)
const win = process.platform === 'win32'
const mac = process.platform === 'darwin'
const ext = win ? 'cmd' : 'command'
// A release bundle (scripts/bundle.mjs, ADR 0041): already built, with its own Node.js; no packages, no build, no Git.
const bundle = (() => { try { return JSON.parse(readFileSync(join(root, 'crewdeck-bundle.json'), 'utf8')) } catch { return null } })()

const stop = (msg) => { console.error(`\n${msg}`); process.exit(1) }
const step = msg => console.log(`\n== ${msg}`)
/** Run a program with its output shown; true when it worked. `shell` only for fixed command lines (npm, npx on Windows). */
const run = (cmd, args = [], opts = {}) => spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts }).status === 0
/** What git printed, or null when it failed. */
const git = (...args) => { const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null }
const option = name => rest.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const installPackages = () => run('npm ci --no-audit --no-fund', [], { shell: true })

function ask(question) {
  if (!process.stdin.isTTY) return Promise.resolve('')
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    let answer = ''
    rl.on('close', () => resolve(answer.trim()))
    rl.question(`${question} `, (a) => { answer = a; rl.close() })
  })
}

// Nuxt's own rule (its package.json, engines).
function nodeOk(version = process.versions.node) {
  const [a, b, c] = version.split('.').map(Number)
  return a >= 26 || (a === 24 && b >= 15) || (a === 22 && (b > 22 || (b === 22 && c >= 3)))
}
function checkNode() {
  if (!nodeOk()) stop(`This computer runs Node.js ${process.versions.node}. Crewdeck needs 24.15 or newer (26 works, and so does 22.22.3 or newer in the 22 line; 23 and 25 do not).`)
}

const onPath = name => (process.env.PATH || '').split(delimiter).filter(Boolean)
  .some(dir => (win ? ['.exe', '.cmd'] : ['']).some(e => existsSync(join(dir, name + e))))

async function checkClaude() {
  if (onPath('claude')) return
  // The official installer puts it here; a terminal opened before that does not have the folder on its PATH yet.
  const own = join(homedir(), '.local', 'bin')
  const addOwn = () => {
    if (existsSync(join(own, win ? 'claude.exe' : 'claude'))) process.env.PATH = `${process.env.PATH}${delimiter}${own}`
    return onPath('claude')
  }
  if (addOwn()) return
  const how = win ? 'winget install --id Anthropic.ClaudeCode -e --source winget'
    : onPath('brew') ? 'brew install --cask claude-code' : 'curl -fsSL https://claude.ai/install.sh | bash'
  const manual = 'Install Claude Code (https://claude.com/claude-code), run "claude" once in a terminal to sign in, then run this again.'
  console.log(`\nClaude Code was not found. Crewdeck shows and runs Claude Code, so it is needed.\nIt can be installed now with:  ${how}`)
  if ((win && !onPath('winget')) || !/^y/i.test(await ask('Install it now? [y/N]'))) stop(manual)
  if (!run(how, [], { shell: true })) stop(`Claude Code was not installed. ${manual}`)
  addOwn()
  console.log('\nClaude Code is installed. Before you start Crewdeck, open a new terminal and run "claude" once to sign in.')
}

/** Is this folder's app running? Building under it would break it. */
async function checkClosed() {
  let running = false
  if (win) {
    // A running app keeps its database module loaded: opening it for writing fails then ('a' would still work).
    const dir = join(root, '.output', 'server')
    const natives = existsSync(dir) ? readdirSync(dir, { recursive: true }).filter(f => String(f).endsWith('.node')) : []
    for (const f of natives) try { closeSync(openSync(join(dir, String(f)), 'r+')) } catch { running = true }
  } else {
    const port = envValue('OBSERVER_PORT') || 4317
    // health: a version from before 2026-12-25 has no hello.
    for (const path of ['hello', 'health']) {
      const r = await fetch(`http://127.0.0.1:${port}/api/${path}`, { signal: AbortSignal.timeout(3000) }).then(r => r.json()).catch(() => null)
      running ||= r?.name === 'Crewdeck'
    }
  }
  if (running) stop(`Crewdeck is running. Close it first (${mac ? 'Cmd+Q in its window' : 'close its window'}), then run this again.`)
}
function sameFile(a, b) {
  try { return readFileSync(a).equals(readFileSync(b)) } catch { return false }
}
function envValue(name) {
  try { return new RegExp(`^${name}=(.*)$`, 'm').exec(readFileSync(join(root, '.env'), 'utf8'))?.[1].trim() } catch {}
}

// ---- shortcuts -------------------------------------------------------------------------------------------------------

// PowerShell gets the folder through the environment, so no character in its name can break the script.
const powershell = script => run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(`$ProgressPreference = 'SilentlyContinue'\n${script}`, 'utf16le').toString('base64')], { env: { ...process.env, CREWDECK_ROOT: root } })
const WIN_ADD = `$s = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop') | Where-Object { $_ })) {
  $l = $s.CreateShortcut((Join-Path $dir 'Crewdeck.lnk'))
  $l.TargetPath = Join-Path $env:CREWDECK_ROOT 'start.cmd'; $l.WorkingDirectory = $env:CREWDECK_ROOT; $l.WindowStyle = 7
  $l.IconLocation = Join-Path $env:CREWDECK_ROOT 'public\\crewdeck.ico'; $l.Description = 'Crewdeck: run and watch Claude Code'
  $l.Save(); 'Shortcut: ' + $l.FullName
}`
// Only shortcuts that start this folder's copy.
const WIN_REMOVE = `$s = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop') | Where-Object { $_ })) {
  $p = Join-Path $dir 'Crewdeck.lnk'
  if ((Test-Path -LiteralPath $p) -and ($s.CreateShortcut($p).TargetPath -eq (Join-Path $env:CREWDECK_ROOT 'start.cmd'))) {
    Remove-Item -LiteralPath $p; 'Removed: ' + $p
  }
}`

/** Crewdeck runs what is in this folder, as you: say so when another account of this computer may change it (every folder made
 *  directly on C:\ is like that; one inside your user folder is not). Accounts by number: their names are translated. */
function warnShared() {
  if (!win) return
  const r = spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Acl -LiteralPath $env:CREWDECK_ROOT).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -in 'S-1-1-0','S-1-5-11','S-1-5-32-545' -and ([int]$_.FileSystemRights -band 2) } | ForEach-Object { 'shared' }`],
    { encoding: 'utf8', env: { ...process.env, CREWDECK_ROOT: root }, timeout: 20_000 })
  if (r.stdout?.includes('shared')) console.log(`\nNote: other accounts on this computer can change files in ${root}, and Crewdeck runs them as you.\nIf you share this computer, move the folder into your user folder (${homedir()}) and run the install file there.`)
}

// macOS: a small app in ~/Applications, so Spotlight and the Dock can start it. It is made on this Mac, so Gatekeeper
// does not ask about it.
const macApp = join(homedir(), 'Applications', 'Crewdeck.app')
const macScript = join(macApp, 'Contents', 'MacOS', 'Crewdeck')
const sh = s => `'${s.replace(/'/g, `'\\''`)}'`
function addMacApp() {
  mkdirSync(dirname(macScript), { recursive: true })
  mkdirSync(join(macApp, 'Contents', 'Resources'), { recursive: true })
  copyFileSync(join(root, 'public', 'crewdeck.icns'), join(macApp, 'Contents', 'Resources', 'crewdeck.icns'))
  writeFileSync(join(macApp, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Crewdeck</string>
  <key>CFBundleIdentifier</key><string>local.crewdeck</string>
  <key>CFBundleExecutable</key><string>Crewdeck</string>
  <key>CFBundleIconFile</key><string>crewdeck</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSUIElement</key><true/>
  <key>LSArchitecturePriority</key><array><string>arm64</string><string>x86_64</string></array>
</dict></plist>
`)
  // Finder starts apps with a bare PATH: the one of this terminal (node, claude, git) is written in.
  writeFileSync(macScript, `#!/bin/sh
# Written by scripts/setup.mjs. Run install.command again after moving the Crewdeck folder or changing Node.js.
fail() { osascript -e 'on run argv' -e 'display dialog (item 1 of argv) with title "Crewdeck" buttons {"OK"} default button 1' -e 'end run' "$1"; exit 1; }
export PATH="$PATH":${sh(process.env.PATH || '')}
LOG="$HOME/Library/Logs/Crewdeck.log"
mkdir -p "$HOME/Library/Logs"
cd ${sh(root)} || fail "The Crewdeck folder was moved or deleted. Run install.command in its new place."
CREWDECK_APP=1 ${bundle ? sh(process.execPath) : 'node'} scripts/desk.mjs > "$LOG" 2>&1 || fail "Crewdeck stopped with an error. The reason is in $LOG. You can also run start.command to see it."
`)
  chmodSync(macScript, 0o755)
  console.log(`App: ${macApp}`)
}
// Linux: a menu entry (freedesktop .desktop file), so the app menu and launchers can start it. Exec's quoting rules:
// inside double quotes, ", `, $ and \ get a backslash. The PATH of this terminal goes in, as on macOS.
const linuxDesktop = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'applications', 'crewdeck.desktop')
const desktopQuote = s => `"${s.replace(/["`$\\]/g, m => `\\${m}`)}"`
function addLinuxDesktop() {
  mkdirSync(dirname(linuxDesktop), { recursive: true })
  writeFileSync(linuxDesktop, `[Desktop Entry]
Type=Application
Name=Crewdeck
Comment=Run and watch Claude Code
Exec=env ${desktopQuote(`PATH=${process.env.PATH || ''}`).replace(/%/g, '%%')} ${desktopQuote(join(root, 'start.command')).replace(/%/g, '%%')}
Path=${root}
Icon=${join(root, 'public', 'favicon.svg')}
Terminal=false
Categories=Development;
X-Crewdeck-Root=${root}
`)
  chmodSync(linuxDesktop, 0o755)
  console.log(`Menu entry: ${linuxDesktop}`)
}
function removeLinuxDesktop() {
  let ours = false
  try { ours = readFileSync(linuxDesktop, 'utf8').includes(`X-Crewdeck-Root=${root}\n`) } catch {}
  if (!ours) return
  rmSync(linuxDesktop, { force: true })
  console.log(`Removed: ${linuxDesktop}`)
}
function removeMacApp() {
  let ours = false
  try { ours = readFileSync(macScript, 'utf8').includes(`cd ${sh(root)} ||`) } catch {}
  if (!ours) return
  rmSync(macApp, { recursive: true, force: true })
  console.log(`Removed: ${macApp}`)
}

// ---- actions ---------------------------------------------------------------------------------------------------------

async function install() {
  checkNode()
  if (root.includes("'")) stop(`The build cannot run in a folder with an apostrophe (') in its path:\n  ${root}\nMove or rename the folder, then run this again.`) // Nuxt writes the path unescaped into its own code
  // An update from the dashboard: the app is running, so the build goes beside it, and only what changed since `from` is done.
  const from = option('from')
  const changed = (...paths) => !from || git('diff', '--quiet', from, 'HEAD', '--', ...paths) === null
  if (!from) {
    await checkClaude()
    await checkClosed()
  }
  const total = bundle ? 2 : 4
  let n = 0
  const next = msg => step(`${++n}/${total} ${msg}`)
  if (!bundle) {
    next('Packages')
    if (!changed('package.json', 'package-lock.json') && existsSync(join(root, 'node_modules'))) console.log('No change.')
    else if (!installPackages()) stop('The packages were not installed: see the message above. Check the internet connection, then run this again.')
    next('Build (about a minute)')
    if (!run('npx nuxt build', [], { shell: true, env: from ? { ...process.env, OBSERVER_BUILD_DIR: '.output-next' } : process.env })) stop('The build failed: see the message above.')
  } else if (!existsSync(join(root, '.output', 'server', 'index.mjs'))) stop('This copy of Crewdeck is incomplete (.output is missing). Download it again.')
  next('Claude Code hook')
  // The installed copy is compared too: an update that was cut short may have left an old one.
  if (!changed('hooks') && sameFile(join(root, 'hooks', 'hook.mjs'), join(homedir(), '.the-observer', 'hook.mjs'))) console.log('No change.')
  else {
    // Exit code 2: the hook belongs to another copy of Crewdeck, and this one runs without its own.
    const hook = spawnSync(process.execPath, [join(root, 'hooks', 'install.mjs'), ...rest.filter(a => a !== '--no-shortcut')], { cwd: root, stdio: 'inherit' })
    if (hook.status !== 0 && hook.status !== 2) stop('The hook was not installed: see the message above.')
  }
  if (from) return console.log('\nDone.') // the shortcuts point at this folder already
  next('Shortcuts')
  if (rest.includes('--no-shortcut')) console.log('Skipped (--no-shortcut).')
  else if (win) { if (!powershell(WIN_ADD)) console.log('The shortcuts were not made. Everything else is ready: use start.cmd.') } else if (mac) addMacApp()
  else if (process.platform === 'linux') addLinuxDesktop()
  else console.log('None on this system: use start.command.')
  warnShared()
  console.log(`\nDone. Start Crewdeck with ${win ? 'its shortcut (Start menu or desktop) or start.cmd' : mac ? 'Spotlight (Cmd+Space, "Crewdeck") or start.command' : process.platform === 'linux' ? 'your app menu ("Crewdeck") or ./start.command' : 'start.command'}.`)
}

async function update() {
  if (bundle) return updateRelease(option('release'))
  const top = git('rev-parse', '--show-toplevel')
  if (!top || realpathSync(top) !== realpathSync(root)) stop('This folder was not made with "git clone" (or Git is not installed), so it cannot update itself. Download the new version and run its install file.')
  if (!git('rev-parse', '--abbrev-ref', '@{u}')) stop('This copy has no online version to update from (its Git branch follows none).')
  const target = option('in-app')
  if (target !== undefined && !/^[0-9a-f]{40,64}$/.test(target)) stop('--in-app needs a full commit hash.')
  if (!target) await checkClosed()
  const before = git('rev-parse', 'HEAD')
  step('Getting the newest version')
  if (!run('git', target ? ['merge', '--ff-only', target] : ['pull', '--ff-only'])) stop('The newest version was not fetched: see the message above. Nothing was changed.')
  // A new process: this file may just have been replaced.
  const { status } = spawnSync(process.execPath, [join(root, 'scripts', 'setup.mjs'), 'install', ...rest, ...(target ? [`--from=${before}`] : [])], { cwd: root, stdio: 'inherit' })
  if (target && status !== 0) {
    step('Putting the old version back')
    const packages = git('diff', '--quiet', before, 'HEAD', '--', 'package.json', 'package-lock.json') === null
    // --keep: never touches a file you changed meanwhile.
    if (!run('git', ['reset', '--keep', before])) stop(`The old version was not put back: see the message above. In a terminal in this folder: git reset --keep ${before}`)
    if (packages && !installPackages()) stop('The old packages were not installed. Crewdeck tries again when it starts.')
    console.log('The update did not work, so the version you had is back.')
  }
  process.exit(status ?? 1)
}

// ---- a release bundle's update -----------------------------------------------------------------------------------------
// Everything is downloaded, checked and unpacked first; until then nothing changes. Then each file of the new version
// takes the old one's place (the old one goes to .update-old, and comes back when a later step fails). The build goes in
// as .output-next: the launcher swaps it in when the server restarts. A running Node.js can't be overwritten on Windows,
// but it can be renamed: the old one stays as node.old until the launcher's next start.
async function updateRelease(version) {
  if (!version) stop(`This copy was installed from a release (${bundle.version}). Update it from Crewdeck (Settings → General → Updates), or download the newest release and run its install file: your history and settings stay.`)
  if (!VERSION.test(version)) stop('--release needs a version like 1.2.3.')
  if (!bundle.repo || !REPO.test(bundle.repo)) stop('This copy does not say where its new versions are published, so it cannot update itself.')
  const name = archiveName(version, bundle.os, bundle.arch)
  const next = join(root, '.update-next')
  const old = join(root, '.update-old')
  rmSync(next, { recursive: true, force: true })
  mkdirSync(next, { recursive: true })

  step(`Getting Crewdeck ${version}`)
  const release = await getJson(`${API()}/repos/${bundle.repo}/releases/tags/v${version}`).catch(e => stop(`The release was not found (${e.message}). Nothing was changed.`))
  const asset = n => release.assets?.find(a => a.name === n)
  const archive = asset(name)
  const sum = asset(`${name}.sha256`)
  if (!archive || !sum) stop(`Release ${version} has no ${name} with its .sha256 file. Nothing was changed.`)
  const download = async (a) => {
    if (!trustedDownload(a.browser_download_url)) stop(`${a.name} is not on GitHub (${a.browser_download_url}). Nothing was changed.`)
    const r = await fetch(a.browser_download_url, { headers: { 'user-agent': 'crewdeck-updater' }, signal: AbortSignal.timeout(10 * 60_000) }).catch(e => ({ ok: false, status: e.message }))
    if (!r.ok) stop(`${a.name} was not downloaded (${r.status}). Nothing was changed.`)
    return Buffer.from(await r.arrayBuffer())
  }
  const want = (await download(sum)).toString('utf8').trim().split(/\s+/)[0]?.toLowerCase()
  const bytes = await download(archive)
  if (!/^[0-9a-f]{64}$/.test(want ?? '') || createHash('sha256').update(bytes).digest('hex') !== want) stop(`${name} does not match its SHA-256, so it was not used. Nothing was changed.`)
  // The checksum comes from the same release, so it only catches a broken download. The signature proves the release was
  // made with Crewdeck's key (scripts/release.mjs); it is asked for as soon as this version knows a key.
  if (releaseKeys().length) {
    const sig = asset(`${name}.sig`)
    if (!sig) stop(`Release ${version} is not signed, so it was not used. Nothing was changed.`)
    if (!signedByUs(bytes, (await download(sig)).toString('utf8'))) stop(`${name} is not signed with Crewdeck's key, so it was not used. Nothing was changed.`)
    console.log('Signature checked.')
  }
  const file = join(next, name)
  writeFileSync(file, bytes)
  if (!run(tarExe(), ['-xf', file, '-C', next])) stop('The new version was not unpacked. Nothing was changed.')
  const src = join(next, name.replace(/\.(zip|tar\.gz)$/, ''))
  let info = null
  try { info = JSON.parse(readFileSync(join(src, 'crewdeck-bundle.json'), 'utf8')) } catch {}
  if (info?.version !== version || info.os !== bundle.os || info.arch !== bundle.arch || !existsSync(join(src, '.output', 'server', 'index.mjs'))) stop(`${name} is not Crewdeck ${version} for this system. Nothing was changed.`)

  step('Putting the new version in place')
  rmSync(old, { recursive: true, force: true })
  mkdirSync(old, { recursive: true })
  const done = [] // [what, undo], in order
  const nodeFile = join('runtime', win ? 'node.exe' : join('bin', 'node'))
  const nodeOld = nodeFile.replace(/node(\.exe)?$/, 'node.old$1')
  const now = new Date()
  try {
    for (const e of readdirSync(src)) {
      if (e === '.output' || e === 'runtime') continue
      // A file that did not change stays: start.cmd may be the batch file running the launcher right now.
      if (!statIsDir(join(src, e)) && sameFile(join(src, e), join(root, e))) continue
      if (existsSync(join(root, e))) { renameSync(join(root, e), join(old, e)); done.push(() => { rmSync(join(root, e), { recursive: true, force: true }); renameSync(join(old, e), join(root, e)) }) }
      else done.push(() => rmSync(join(root, e), { recursive: true, force: true }))
      renameSync(join(src, e), join(root, e))
      // The server compares the launcher's files with its start time (restart.ts): only a changed one asks for a reopen.
      touchChanged(join(root, e), join(old, e), now)
    }
    if (!sameFile(join(src, nodeFile), join(root, nodeFile))) {
      rmSync(join(root, nodeOld), { force: true })
      renameSync(join(root, nodeFile), join(root, nodeOld))
      done.push(() => { rmSync(join(root, nodeFile), { force: true }); renameSync(join(root, nodeOld), join(root, nodeFile)) })
      cpSync(join(src, nodeFile), join(root, nodeFile))
      if (!win) chmodSync(join(root, nodeFile), 0o755)
      cpSync(join(src, 'runtime', 'LICENSE'), join(root, 'runtime', 'LICENSE'))
      touch(join(root, nodeFile), now)
    }
    rmSync(join(root, '.output-next'), { recursive: true, force: true })
    renameSync(join(src, '.output'), join(root, '.output-next'))
    done.push(() => rmSync(join(root, '.output-next'), { recursive: true, force: true }))

    step('Claude Code hook')
    // The new hook installer, in a new process; with --from it skips the questions and the shortcuts.
    const hook = spawnSync(process.execPath, [join(root, 'scripts', 'setup.mjs'), 'install', '--from=release'], { cwd: root, stdio: 'inherit' })
    if (hook.status !== 0) throw new Error('the hook was not installed (see above)')
  } catch (err) {
    step('Putting the old version back')
    for (const undo of done.reverse()) try { undo() } catch (e) { console.error(`  ${e.message}`) }
    rmSync(next, { recursive: true, force: true })
    stop(`The update did not work (${err.message}), so the version you had is back.`)
  }
  rmSync(next, { recursive: true, force: true })
  rmSync(old, { recursive: true, force: true, maxRetries: 3 })
  console.log(`\nCrewdeck ${version} is in place. The server restarts with it now.`)
}
function statIsDir(p) { try { return readdirSync(p) && true } catch { return false } }
function touch(p, at) { try { utimesSync(p, at, at) } catch {} }
function touchChanged(p, before, at) {
  if (statIsDir(p)) for (const e of readdirSync(p)) touchChanged(join(p, e), join(before, e), at)
  else if (!sameFile(p, before)) touch(p, at)
  else try { const st = statSync(before); utimesSync(p, st.atime, st.mtime) } catch {} // the archive's time may be later than the launcher's start
}

async function uninstall() {
  await checkClosed()
  step('Claude Code hook')
  if (!run(process.execPath, [join(root, 'hooks', 'install.mjs'), '--uninstall'])) stop('The hook was not removed: see the message above.')
  step('Shortcuts')
  if (win) powershell(WIN_REMOVE)
  else if (mac) removeMacApp()
  else if (process.platform === 'linux') removeLinuxDesktop()
  step('History')
  const custom = envValue('OBSERVER_DATA_DIR')
  const home = join(localBase(), 'the-observer')
  if (custom) console.log(`Kept in ${custom} (the folder set in .env).`)
  else if (existsSync(join(home, 'data', 'observer.db'))) {
    console.log(`Your sessions, settings and statistics are in ${home}`)
    if ((await ask('Delete them too? This cannot be undone. Type "delete", or press Enter to keep them:')).toLowerCase() === 'delete') {
      for (const d of ['data', 'edge-profile']) rmSync(join(home, d), { recursive: true, force: true, maxRetries: 5 })
      try { rmdirSync(home) } catch {} // something else is in there: keep it
      console.log('Deleted.')
    } else console.log('Kept. A new install finds them again.')
  } else console.log('None found.')
  console.log(`\nDone. To finish, delete this folder: ${root}`)
}

if (action === 'check-node') checkNode()
else if (action === 'install') await install()
else if (action === 'update') await update()
else if (action === 'uninstall') await uninstall()
else stop(`Use install.${ext}, update.${ext} or uninstall.${ext}.`)
