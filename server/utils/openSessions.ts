// Sessions that were open before Crewdeck started. Hooks report a session only when something happens in it, so one that
// waits for the user, or is in a long step, would stay off the board until its next event. Asked once, at the start:
// from then on the hooks report every change.
import { execFile } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readOpenSessions } from '../adapters/claude-code/open'

/** Claude Code's configuration folders that have our hook: ~/.claude, and others next to it (CLAUDE_CONFIG_DIR, e.g.
 *  ~/.claude-work for a second account; the app's own environment does not have that variable). Without the hook a
 *  session would never change on the board. */
function hookedClaudeDirs(): string[] {
  const home = homedir()
  const dirs = new Set(readdirSync(home).filter(n => n.startsWith('.claude')).map(n => join(home, n)))
  if (process.env.CLAUDE_CONFIG_DIR) dirs.add(process.env.CLAUDE_CONFIG_DIR)
  return [...dirs].filter((dir) => {
    try { return readFileSync(join(dir, 'settings.json'), 'utf8').includes('.the-observer/hook.mjs') } catch { return false }
  })
}

function listOpen(claudeDir: string): Promise<string> {
  const env = childEnv({ CLAUDE_CONFIG_DIR: claudeDir === join(homedir(), '.claude') ? undefined : claudeDir })
  return new Promise((resolve, reject) => {
    execFile(claudeExe(), ['agents', '--json'], { cwd: homedir(), env, timeout: 30_000, windowsHide: true, maxBuffer: 4_000_000 }, (err, out) => err ? reject(err) : resolve(out))
  })
}

export async function findOpenSessions() {
  for (const dir of hookedClaudeDirs()) {
    try {
      const n = addOpenSessions(readOpenSessions(dir, await listOpen(dir)))
      if (n) console.log(`[observer] ${n} session${n === 1 ? '' : 's'} already open`)
    } catch (err) {
      // An older Claude Code without the command: those sessions appear on their next event.
      console.warn('[observer] could not list the open sessions', (err as Error).message.split('\n')[0])
    }
  }
}
