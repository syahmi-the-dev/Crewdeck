// Crewdeck's own updates (Settings → General → Updates). The check is a `git fetch` in Crewdeck's folder: at start, then
// once a day, only under the launcher and while Settings → Data → Check for updates is on. It only looks; installing
// takes a click, because it runs the new code on this machine. The update itself is scripts/setup.mjs update --in-app.
// A release bundle (ADR 0041) has no Git: it asks GitHub for newer releases instead (scripts/release.mjs), and the
// update is scripts/setup.mjs update --release=<version>.
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AppUpdate } from '#shared/types'
import { version as packageVersion } from '../../package.json'
import { newerReleases, releaseKeys, REPO } from '../../scripts/release.mjs'

/** crewdeck-bundle.json of a release bundle; null in a clone. */
export function bundleInfo(root = process.cwd()): { version: string, os: string, arch: string, repo?: string } | null {
  try { return JSON.parse(readFileSync(join(root, 'crewdeck-bundle.json'), 'utf8')) } catch { return null }
}

async function readRelease(bundle: NonNullable<ReturnType<typeof bundleInfo>>): Promise<AppUpdate> {
  const none = { checkedAt: Date.now(), commits: [], target: null, blocked: null, error: null }
  if (!bundle.repo || !REPO.test(bundle.repo)) return { ...none, blocked: 'This copy does not say where its new versions are published, so it cannot update itself.' }
  try {
    const list = await newerReleases(bundle)
    if (!list.length) return none
    return { ...none, target: list[0]!.version, commits: list.slice(0, 50).map(r => ({ short: r.version, date: r.date, subject: r.title.includes(r.version) ? r.title : `${r.version} · ${r.title}` })) }
  } catch {
    return { ...none, error: 'The online version could not be read. Check the internet connection, and that you have access to the repository.' }
  }
}

const DAY = 24 * 3600_000
let last: AppUpdate = { checkedAt: null, commits: [], target: null, blocked: null, error: null }
let checking: Promise<AppUpdate> | null = null

export const updateState = () => last

/** What the online version has that this folder does not. `fetch` false: from what the last fetch saw. */
export async function readUpdate(root: string, fetch = true): Promise<AppUpdate> {
  const bundle = bundleInfo(root)
  if (bundle) return fetch ? readRelease(bundle) : last
  // In the background nobody can answer a sign-in question, so Git must fail instead of asking.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -oBatchMode=yes' }
  const git = (...args: string[]) => new Promise<string>((resolve, reject) => {
    execFile('git', ['-C', root, ...args], { env, windowsHide: true, timeout: 60_000 }, (err, out) => err ? reject(err) : resolve(out.trim()))
  })
  const none = { checkedAt: Date.now(), commits: [], target: null, blocked: null, error: null }
  const top = await git('rev-parse', '--show-toplevel').catch(() => '')
  if (!top || !existsSync(top) || realpathSync(top) !== realpathSync(root)) return { ...none, blocked: 'This copy was not made with "git clone" (or Git is not installed), so it cannot update itself.' }
  if (!await git('rev-parse', '--abbrev-ref', '@{u}').catch(() => '')) return { ...none, blocked: 'This copy has no online version to update from (its Git branch follows none).' }
  let error: string | null = null
  if (fetch) await git('fetch', '--quiet').catch(() => { error = 'The online version could not be read. Check the internet connection, and that you have access to the repository.' })
  const lines = (await git('log', '-50', '--format=%h%x09%ct%x09%s', 'HEAD..@{u}')).split('\n').filter(Boolean)
  if (!lines.length) return { ...none, error }
  const commits = lines.map((l) => {
    const [short = '', date, ...subject] = l.split('\t')
    return { short, date: Number(date) * 1000, subject: subject.join(' ') }
  })
  const target = await git('rev-parse', '@{u}')
  // This folder may be someone's working copy: never build over their work.
  const blocked = await git('status', '--porcelain', '--untracked-files=no') ? 'This folder has uncommitted changes. Commit them or undo them first.'
    : Number(await git('rev-list', '--count', '@{u}..HEAD')) ? 'This folder has commits of its own that are not online. Merge the new version yourself (git pull).' : null
  return { ...none, commits, target, blocked, error }
}

export function checkForUpdate(): Promise<AppUpdate> {
  checking ??= readUpdate(process.cwd()).then(u => last = u).finally(() => { checking = null })
  return checking
}

// ---- automatic updates (Settings → Data → Install updates automatically; ADR 0042) --------------------------------------
// Only when nothing needs this Crewdeck: no session working or waiting for an approval (a New Chat's turn counts, it
// reports through the same hooks). Else the next minute's timer tries again, so a busy day ends in an update at the next
// quiet moment, or at the next start. Only a release bundle installs by itself, and only when this version knows a release
// key, so what goes in was signed by Crewdeck. A clone never does: its update is whatever reached the branch it follows,
// run (git pull, npm ci, build) with nobody looking; a stolen maintainer account would reach every such copy. One try per
// version: a failed one waits for a click.
let tried: string | null = null
const BUSY = ['thinking', 'running_tool', 'waiting_subagent', 'needs_approval']
export const quietNow = () => !useDb().prepare(`SELECT 1 FROM sessions WHERE status IN (${BUSY.map(() => '?').join(',')}) LIMIT 1`).get(...BUSY)

export function autoInstallUpdate() {
  if (!process.env.OBSERVER_LAUNCHER) return
  const settings = getSettings()
  if (!settings.checkUpdates || !settings.autoUpdate || !last.target || last.blocked || tried === last.target) return
  if (!autoUpdatePossible() || restartState().state !== 'idle' || !quietNow()) return
  tried = last.target
  console.log(`[observer] installing update ${last.target} by itself (nothing is working)`)
  installReleaseAndRestart(last.target)
}
/** Can this copy install by itself at all: a release bundle that knows a release key. */
export const autoUpdatePossible = () => !!bundleInfo() && releaseKeys().length > 0

// "Updated to x.y.z": the data folder keeps the version that last started; another one means this start is its first.
let updated: { from: string, to: string } | null = null
export const currentVersion = () => bundleInfo()?.version ?? packageVersion
export const justUpdated = () => updated
export function noteVersion() {
  const file = join(dataDir(), 'version')
  const now = currentVersion()
  let before = ''
  try { before = readFileSync(file, 'utf8').trim() } catch {}
  if (before && before !== now) updated = { from: before, to: now }
  if (before !== now) writeFileSync(file, `${now}\n`)
}

/** Called by the timer. */
export function autoCheckUpdate() {
  if (!process.env.OBSERVER_LAUNCHER || !getSettings().checkUpdates) return
  if (last.checkedAt && Date.now() - last.checkedAt < DAY) return
  checkForUpdate().catch(err => console.error('[observer] update check failed', err.message))
}

/** Installs the version the page showed (not one that came online since), then restarts. */
export async function installUpdate(shown: unknown) {
  requireLauncher()
  last = { ...await readUpdate(process.cwd(), false), checkedAt: last.checkedAt }
  if (last.blocked || !last.target) throw createError({ statusCode: 409, statusMessage: last.blocked ?? 'There is no newer version. Check again first.' })
  if (shown !== last.target) throw createError({ statusCode: 409, statusMessage: 'The list of changes was not up to date. It is now: look at it, then press Update again.' })
  return bundleInfo() ? installReleaseAndRestart(last.target) : installAndRestart(last.target)
}
