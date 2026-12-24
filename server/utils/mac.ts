// The macOS programs Crewdeck uses: `open` (links, files, apps) and `osascript` (notifications, dialogs, Terminal).
// Never through a shell: every value is one argument of its own. Not yet run on a real Mac (docs/how-to/install-and-run.md).
import { execFile } from 'node:child_process'

export const isMac = process.platform === 'darwin'

function run(command: string, args: string[], timeout = 15_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout }, (err, stdout, stderr) => err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout.trim()))
  })
}

/** `open` with its arguments; fails when macOS cannot open it (no such app or file). */
export const macOpen = (args: string[]) => run('open', args)

/** Run an AppleScript given as lines. Values go in as `argv` (after "on run argv"), never into the script's text.
 *  "--" ends osascript's own options, so a value that starts with "-" stays a value. */
export const osascript = (lines: string[], argv: string[] = [], timeout?: number) =>
  run('osascript', [...lines.flatMap(l => ['-e', l]), '--', ...argv], timeout)
