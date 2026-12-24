// Which program a session runs in, from the environment the hook gets (detectSource() in hooks/hook.mjs). The real hook
// runs from a throwaway folder with no server, so the event lands in its spool file.
// Run: node scripts/hookSource.test.mjs   (part of npm test)
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'obs-source-'))
copyFileSync(resolve(import.meta.dirname, '../hooks/hook.mjs'), join(dir, 'hook.mjs'))
writeFileSync(join(dir, 'config.json'), JSON.stringify({ url: 'http://127.0.0.1:9/api/events', token: 'x' }))
const { PATH, SystemRoot } = process.env
const sourceOf = (env) => {
  spawnSync(process.execPath, [join(dir, 'hook.mjs')], { env: { PATH, SystemRoot, ...env }, input: '{"hook_event_name":"UserPromptSubmit","session_id":"a"}' })
  return JSON.parse(readFileSync(join(dir, 'spool.jsonl'), 'utf8').trim().split('\n').at(-1))._observer.source
}
const ide = { CLAUDE_CODE_ENTRYPOINT: 'claude-vscode', VSCODE_PID: '1' }
const cases = [
  ['VS Code on Windows', { ...ide, VSCODE_CODE_CACHE_PATH: 'C:\\Users\\a\\AppData\\Roaming\\Code\\CachedData\\1' }, 'VS Code'],
  ['a VS Code terminal', { TERM_PROGRAM: 'vscode', VSCODE_GIT_ASKPASS_NODE: 'C:\\Users\\a\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe' }, 'VS Code'],
  ['VS Code on a Mac', { ...ide, VSCODE_GIT_ASKPASS_NODE: '/Applications/Visual Studio Code.app/Contents/MacOS/Electron' }, 'VS Code'],
  ['Cursor on Windows', { ...ide, VSCODE_CODE_CACHE_PATH: 'C:\\Users\\a\\AppData\\Roaming\\Cursor\\CachedData\\1' }, 'Cursor'],
  ['Cursor on a Mac', { ...ide, VSCODE_GIT_ASKPASS_NODE: '/Applications/Cursor.app/Contents/MacOS/Cursor' }, 'Cursor'],
  ['Antigravity by its folder', { ...ide, VSCODE_CODE_CACHE_PATH: 'C:\\Users\\a\\AppData\\Roaming\\Antigravity IDE\\CachedData\\1' }, 'Antigravity'],
  ['Antigravity by its variable', { ...ide, ANTIGRAVITY_X: '1' }, 'Antigravity'],
  ['an editor that does not say which', ide, 'Antigravity'],
  ['Claude Desktop', { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' }, 'Desktop'],
  ['a terminal', { CLAUDE_CODE_ENTRYPOINT: 'cli' }, 'Terminal'],
  ['a New Chat', { ...ide, OBSERVER_DESK: '1' }, 'Desk'],
]
try {
  for (const [name, env, want] of cases) assert.equal(sourceOf(env), want, name)
} finally { rmSync(dir, { recursive: true, force: true }) }
console.log('hookSource: ok')
