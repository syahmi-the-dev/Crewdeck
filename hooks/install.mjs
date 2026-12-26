#!/usr/bin/env node
// Installs Crewdeck hook for Claude Code on this machine.
//   node hooks/install.mjs              install or update
//   node hooks/install.mjs --uninstall  remove the hook entries
//   node hooks/install.mjs --stop       also allow Stop from the dashboard (remembered; --no-stop turns it off).
//                                       The tool hook then runs synchronously: adds Node start-up time to
//                                       every tool call, in every session.
//
// What it does:
//   1. Copies hook.mjs to ~/.the-observer/ and writes config.json (URL + token).
//   2. Writes .env in the repo (the token, read by the server when it starts).
//   3. Merges the hook entries into ~/.claude/settings.json, keeping a backup and
//      any hooks you already have. Safe to run again. Sets the status line (usage limits) unless you have one.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'

const uninstall = process.argv.includes('--uninstall')
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fwd = p => p.replace(/\\/g, '/')

const home = homedir()
const hookDir = join(home, '.the-observer')
const claudeDir = process.env.CLAUDE_CONFIG_DIR || join(home, '.claude')
const settingsPath = join(claudeDir, 'settings.json')
const hookPath = fwd(join(hookDir, 'hook.mjs'))
// macOS: an app started from the Dock may give its hooks a PATH without node (Homebrew, nvm), so this node's folder is added.
const nodeDirs = process.platform === 'win32' ? [] : (process.env.PATH ?? '').split(':').filter(d => d && existsSync(join(d, 'node'))).slice(0, 1)
// A release bundle (ADR 0041) has its own Node.js, which the hook uses: no node on the PATH needed, none to break it.
const bundled = existsSync(join(repo, 'crewdeck-bundle.json'))
const command = uninstall ? '' : bundled ? `${nodeCommand(process.execPath)} "${hookPath}"`
  : `${nodeDirs.length ? `PATH="$PATH:${nodeDirs[0]}" ` : ''}node "${hookPath}"`

/** The bundle's node, written so the shell that runs the hook starts it. Windows runs hooks in Git Bash or PowerShell, and
 *  PowerShell reads a quoted first word as text, not as a program: a path with a space becomes its short (8.3) name. */
function nodeCommand(exe) {
  if (process.platform !== 'win32') return `"${exe}"`
  if (!/\s/.test(exe)) return fwd(exe)
  // Verbatim: Node would escape the inner quotes in a way cmd does not read. /s takes off the outer pair.
  const r = spawnSync('cmd.exe', ['/d', '/s', '/c', `"for %I in ("${exe}") do @echo %~sI"`], { encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true })
  const short = r.status === 0 ? r.stdout.trim().split(/\r?\n/).pop() : ''
  if (short && !/\s/.test(short) && existsSync(short)) return fwd(short)
  console.error(`\n! ${exe} has a space in its path and Windows gives it no short name, so the hook uses "node" from the PATH.\n  Install Crewdeck in a folder without spaces if Claude Code sessions do not show up.`)
  return 'node'
}
const files = process.platform === 'win32' ? { start: 'start.cmd', install: 'install.cmd' } : { start: 'start.command', install: 'install.command' }

// A second copy on its own port (OBSERVER_PORT in its .env) must not take the one hook over from the first copy, or remove it.
const envPath = join(repo, '.env')
const read = (path, re) => { try { return re.exec(readFileSync(path, 'utf8'))?.[1] } catch {} }
const ownPort = read(envPath, /^OBSERVER_PORT=(\d+)/m)
const hookPort = read(join(hookDir, 'config.json'), /127\.0\.0\.1:(\d+)/)
const othersHook = !process.env.OBSERVER_PORT && ownPort && hookPort && ownPort !== hookPort
const port = process.env.OBSERVER_PORT || ownPort || '4317'

const EVENTS = [
  ['SessionStart', false],
  ['UserPromptSubmit', false],
  ['PreToolUse', true],
  ['PostToolUse', true],
  ['PostToolUseFailure', true],
  ['PermissionRequest', true],
  ['Notification', false],
  ['SubagentStart', false],
  ['SubagentStop', false],
  ['TaskCreated', false],
  ['TaskCompleted', false],
  ['Stop', false],
  ['StopFailure', false],
  ['PreCompact', false],
  ['SessionEnd', false]
]

const isOurs = h => typeof h?.command === 'string' && h.command.replace(/\\/g, '/').includes('.the-observer/hook.mjs')

function readSettings() {
  if (!existsSync(settingsPath)) return {}
  const text = readFileSync(settingsPath, 'utf8')
  if (!text.trim()) return {}
  try {
    return JSON.parse(text)
  } catch (err) {
    console.error(`\n✗ ${settingsPath} is not valid JSON, so nothing was changed.\n  ${err.message}\n  Fix the file, then run this again.`)
    process.exit(1)
  }
}

function stripOurs(settings) {
  const hooks = settings.hooks ?? {}
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) continue
    const kept = groups
      .map(g => ({ ...g, hooks: Array.isArray(g.hooks) ? g.hooks.filter(h => !isOurs(h)) : g.hooks }))
      .filter(g => !Array.isArray(g.hooks) || g.hooks.length > 0)
    if (kept.length) hooks[event] = kept
    else delete hooks[event]
  }
  if (Object.keys(hooks).length) settings.hooks = hooks
  else delete settings.hooks
  if (isOurs(settings.statusLine)) delete settings.statusLine
  return settings
}

function saveSettings(settings) {
  mkdirSync(claudeDir, { recursive: true })
  if (existsSync(settingsPath)) {
    const backup = `${settingsPath}.observer-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`
    copyFileSync(settingsPath, backup)
    console.log(`  backup   ${backup}`)
  }
  writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`)
}

// Older versions also hooked Antigravity's own agents (~/.gemini/config/hooks.json, key "the-observer").
// Crewdeck is Claude Code only now: that entry is removed on install and uninstall; other keys are kept.
const agyHooksPath = join(home, '.gemini', 'config', 'hooks.json')
function removeOldAgyHook() {
  try {
    const hooks = JSON.parse(readFileSync(agyHooksPath, 'utf8') || '{}')
    if (!hooks['the-observer']) return false
    copyFileSync(agyHooksPath, `${agyHooksPath}.observer-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`)
    delete hooks['the-observer']
    writeFileSync(agyHooksPath, `${JSON.stringify(hooks, null, 2)}\n`)
    return true
  } catch {
    return false // no such file, or not JSON: leave it alone
  }
}

if (uninstall) {
  if (othersHook) {
    console.log(`\nThe Claude Code hook reports to another copy of Crewdeck (port ${hookPort}), so it was left in place.`)
    process.exit(0)
  }
  saveSettings(stripOurs(readSettings()))
  if (removeOldAgyHook()) console.log(`\n✓ Removed an old Crewdeck entry from ${fwd(agyHooksPath)}`)
  console.log(`\n✓ Removed Crewdeck hooks from ${settingsPath}`)
  console.log(`  ${hookDir} was left in place; delete it if you no longer need it.\n`)
  process.exit(0)
}

if (othersHook) {
  console.error(`\n✗ Nothing was changed. This copy runs on port ${ownPort}, but the Claude Code hook on this computer already reports to another copy on port ${hookPort}.\n  This copy runs without it: use ${files.start}. To move the hook here, delete .env in this folder and run ${files.install} again.`)
  process.exit(2) // scripts/setup.mjs goes on after this one
}

// 1. Hook script and its config
mkdirSync(hookDir, { recursive: true })
copyFileSync(join(repo, 'hooks', 'hook.mjs'), join(hookDir, 'hook.mjs'))
const cfgPath = join(hookDir, 'config.json')
let cfg = {}
try {
  cfg = JSON.parse(readFileSync(cfgPath, 'utf8'))
} catch {}
const token = cfg.token || randomBytes(24).toString('hex')
const stop = process.argv.includes('--stop') ? true : process.argv.includes('--no-stop') ? false : cfg.stop === true
writeFileSync(cfgPath, `${JSON.stringify({ url: `http://127.0.0.1:${port}/api/events`, token, stop }, null, 2)}\n`)

// 2. .env: the server reads the token (and port) from it when it starts on this machine. Lines you added are kept.
const header = '# Written by hooks/install.mjs. Read by the server at start-up.'
const added = existsSync(envPath)
  ? readFileSync(envPath, 'utf8').split(/\r?\n/).filter(l => l.trim() && l !== header && !/^\s*(OBSERVER_TOKEN|OBSERVER_PORT|TZ)\s*=/.test(l))
  : []
const env = [
  header,
  `OBSERVER_TOKEN=${token}`,
  `OBSERVER_PORT=${port}`,
  `TZ=${Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'}`,
  ...added,
  ''
].join('\n')
writeFileSync(envPath, env)
// Both hold the token (macOS: for you only; on Windows your user folder already is).
for (const f of [cfgPath, envPath]) try { chmodSync(f, 0o600) } catch {}

// 3. Claude Code settings
const settings = stripOurs(readSettings())
settings.hooks ??= {}
for (const [event, tool] of EVENTS) {
  // PermissionRequest runs synchronously so it can return a dashboard decision (Settings →
  // Approve from the browser). With that off it returns right after reporting the event.
  // IDE / Desktop sessions may wait until answered (up to 1 hour), hence the timeout.
  // With --stop, PreToolUse waits for the server's answer so a Stop from the dashboard can end the turn.
  const entry = { hooks: [event === 'PermissionRequest' ? { type: 'command', command, timeout: 3660 }
    : event === 'PreToolUse' && stop ? { type: 'command', command: `${command} --gate`, timeout: 10 }
      : { type: 'command', command, async: true }] }
  // Reply from the browser: waits in the background after each turn; exit 2 wakes the session.
  // With the setting off the server answers waitMs 0 and it exits at once.
  if (event === 'Stop') entry.hooks.push({ type: 'command', command: `${command} --wake`, asyncRewake: true, timeout: 3660 })
  if (tool) entry.matcher = '*'
  settings.hooks[event] = [...(settings.hooks[event] ?? []), entry]
}
// Status line: Claude Code hands it the plan usage limits, shown in the dashboard's navbar. Yours is kept if you have one.
const ownStatus = !!settings.statusLine
if (!ownStatus) settings.statusLine = { type: 'command', command: `${command} --status` }
saveSettings(settings)
const oldAgy = removeOldAgyHook()

console.log(`
✓ Crewdeck hook installed
  hook     ${hookPath}
  settings ${fwd(settingsPath)} (${EVENTS.length} events)
${oldAgy ? `  cleanup  removed the old entry from ${fwd(agyHooksPath)}\n` : ''}  limits   ${ownStatus ? 'your own status line was kept, so usage limits are not reported' : 'status line set: plan usage limits go to the navbar'}
  stop     ${stop ? 'on: Stop from the dashboard works (tool calls wait for the hook)' : 'off (node hooks/install.mjs --stop to allow Stop from the dashboard)'}
  .env     ${fwd(envPath)}

Next: ${files.start} (see README)
New Claude Code sessions report automatically. Sessions already open start
reporting on their next event.
`)
