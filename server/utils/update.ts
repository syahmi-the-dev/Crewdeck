// Crewdeck's own updates (Settings → General → Updates). The check is a `git fetch` in Crewdeck's folder: at start, then
// once a day, only under the launcher and while Settings → Data → Check for updates is on. It only looks; installing
// takes a click, because it runs the new code on this machine. The update itself is scripts/setup.mjs update --in-app.
import { execFile } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import type { AppUpdate } from '#shared/types'

const DAY = 24 * 3600_000
let last: AppUpdate = { checkedAt: null, commits: [], target: null, blocked: null, error: null }
let checking: Promise<AppUpdate> | null = null

export const updateState = () => last

/** What the online version has that this folder does not. `fetch` false: from what the last fetch saw. */
export async function readUpdate(root: string, fetch = true): Promise<AppUpdate> {
  // In the background nobody can answer a sign-in question, so Git must fail instead of asking.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -oBatchMode=yes' }
  const git = (...args: string[]) => new Promise<string>((resolve, reject) => {
    execFile('git', ['-C', root, ...args], { env, windowsHide: true, timeout: 60_000 }, (err, out) => err ? reject(err) : resolve(out.trim()))
  })
  const none = { checkedAt: Date.now(), commits: [], target: null, blocked: null, error: null }
  const top = await git('rev-parse', '--show-toplevel').catch(() => '')
  // .native: also makes a Windows short name (C:\Users\RUNNER~1) the long one, which is what Git answers.
  if (!top || !existsSync(top) || realpathSync.native(top) !== realpathSync.native(root)) return { ...none, blocked: 'This copy was not made with "git clone" (or Git is not installed), so it cannot update itself.' }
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
  return installAndRestart(last.target)
}
