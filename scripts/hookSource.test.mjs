// Which program a session runs in, from the environment the hook gets (detectSource() in hooks/hook.mjs). The real hook
// runs from a throwaway folder with no server, so the event lands in its spool file. Also: when the page asks to run the
// install file again (oldHook() in server/utils/restart.ts).
// Run: node scripts/hookSource.test.mjs   (part of npm test)
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createJiti } from 'jiti'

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

  const { oldHook } = await createJiti(resolve(import.meta.dirname, '../x.mjs')).import(resolve(import.meta.dirname, '../server/utils/restart.ts'))
  const [root, home] = [join(dir, 'copy'), join(dir, 'home')]
  mkdirSync(join(root, 'hooks'), { recursive: true })
  mkdirSync(join(home, '.the-observer'), { recursive: true })
  const old = (installed, port = 4317) => {
    if (installed === null) rmSync(join(home, '.the-observer', 'hook.mjs'), { force: true })
    else writeFileSync(join(home, '.the-observer', 'hook.mjs'), installed)
    writeFileSync(join(home, '.the-observer', 'config.json'), JSON.stringify({ url: `http://127.0.0.1:${port}/api/events` }))
    return oldHook(root, home, '4317')
  }
  assert.equal(old('one\n'), false, 'no hook in this folder: nothing to compare')
  writeFileSync(join(root, 'hooks', 'hook.mjs'), 'one\n')
  assert.equal(old('one\n'), false, 'the same hook')
  assert.equal(old('one\r\n'), false, 'only the line ends differ')
  assert.equal(old('zero\n'), true, 'another version')
  assert.equal(old('zero\n', 4400), false, 'the hook of another copy')
  assert.equal(old(null), true, 'no hook installed')
} finally { rmSync(dir, { recursive: true, force: true }) }
console.log('hookSource: ok')
