// Live check of Stop and Pause on a real Claude Code turn started outside the dashboard (the hook path, not a Desk
// chat). Runs `claude -p` (Haiku, a few cents) on a task of several one-at-a-time Read calls in a temp folder, with
// OBSERVER_URL pointing the installed hook at a throwaway server, then presses Stop (run 1) or Pause (run 2) after the
// first tool call and checks that the turn ends early with the right status. Needs the hook installed with --stop
// (`node hooks/install.mjs --stop`, hook v12+) and a build.
//   node scripts/stopPause.test.mjs              (OBSERVER_TEST_SERVER=<build>/server/index.mjs for a build elsewhere)
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4320
const base = `http://127.0.0.1:${PORT}`
const work = mkdtempSync(join(tmpdir(), 'observer-stop-'))
const FILES = 8

const installed = readFileSync(join(homedir(), '.the-observer', 'hook.mjs'), 'utf8')
assert.ok(installed.includes('OBSERVER_URL'), 'installed hook follows OBSERVER_URL (re-run node hooks/install.mjs)')
assert.ok(/hook\.mjs\\?"? --gate/.test(readFileSync(join(homedir(), '.claude', 'settings.json'), 'utf8')), 'hook installed with --stop')

// The installed hook sends nothing to a server that does not hold its token.
const { token } = JSON.parse(readFileSync(join(homedir(), '.the-observer', 'config.json'), 'utf8'))
const server = spawn(process.execPath, [process.env.OBSERVER_TEST_SERVER || join(root, '.output', 'server', 'index.mjs')], {
  cwd: root, stdio: 'ignore',
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(PORT), OBSERVER_DATA_DIR: join(work, 'data'), OBSERVER_SPOOL_DIR: join(work, 'spool'), OBSERVER_TOKEN: token },
})
const kill = pid => process.platform === 'win32' ? spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }) : process.kill(pid)
const H = { 'content-type': 'application/json', origin: base }
const detail = id => fetch(`${base}/api/sessions/${id}`).then(r => r.ok ? r.json() : null)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const wait = async (fn, ms, what) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(500)) { const v = await fn(); if (v) return v }
  throw new Error(`timeout: ${what}`)
}

/** Starts a turn, presses `action` after the first Read finished, returns what happened. */
async function run(action) {
  const dir = join(work, action)
  mkdirSync(dir)
  for (let i = 1; i <= FILES; i++) writeFileSync(join(dir, `part${i}.txt`), `This is part ${i}.\n`)
  const prompt = `Read the files part1.txt to part${FILES}.txt in this folder with the Read tool, strictly one file per message `
    + '(never two tool calls at once). After each file write one short sentence about it. When all are read, write DONE.'
  const child = spawn(`claude -p --model haiku --output-format stream-json --verbose --allowedTools Read --permission-mode default "${prompt}"`, {
    cwd: dir, shell: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, OBSERVER_URL: `${base}/api/events` },
  })
  let out = ''
  child.stdout.on('data', d => { out += d })
  const exited = new Promise(r => child.on('exit', r))
  const sid = await wait(() => out.match(/"session_id":"([0-9a-f-]{36})"/)?.[1], 60000, 'claude started')
  const first = await wait(async () => { const d = await detail(sid); return d?.tools?.some(t => t.ended_at) && d }, 90000, 'first tool call')
  const reply = await fetch(`${base}/api/sessions/${sid}/${action}`, { method: 'POST', headers: H, body: '{}' })
  assert.equal(reply.status, 200, `${action} accepted (${await reply.text()})`)
  const pressedAt = Date.now()
  // claude -p is one turn: when it ends (Stop's continue:false, or Pause's early report) the process exits and
  // SessionEnd sets Ended at once, so record every status seen from the press on instead of checking the last one.
  const seen = []
  let done = false
  const watch = (async () => {
    while (!done) {
      const d = await detail(sid).catch(() => null)
      const k = d?.session && `${d.session.status}: ${d.session.statusDetail ?? ''}`
      if (k && seen.at(-1) !== k) seen.push(k)
      await sleep(150)
    }
  })()
  const code = await Promise.race([exited, sleep(180000).then(() => 'timeout')])
  if (code === 'timeout') kill(child.pid)
  await sleep(3000)
  done = true
  await watch
  const reads = (out.match(/"name":"Read"/g) || []).length
  console.log(`${action}: exit ${code}, statuses seen: ${seen.join(' → ')}`)
  return { sid, reads, seen: seen.join(' | '), seconds: Math.round((Date.now() - pressedAt) / 1000), out }
}

try {
  await wait(async () => (await fetch(`${base}/api/health`).catch(() => null))?.ok, 30000, 'server up')
  const stop = await run('stop')
  console.log(`Stop: ${stop.reads} of ${FILES} reads, ended ${stop.seconds} s after the press`)
  assert.ok(stop.reads < FILES, 'Stop ended the turn before all files were read')
  assert.match(stop.seen, /Stopped from Crewdeck/)

  const pause = await run('pause')
  const last = [...pause.out.matchAll(/"result":"((?:[^"\\]|\\.)*)"/g)].pop()?.[1] ?? ''
  console.log(`Pause: ${pause.reads} of ${FILES} reads, ended ${pause.seconds} s after the press`)
  console.log(`Pause: Claude's last words: ${JSON.parse(`"${last}"`).slice(0, 200).replace(/\s+/g, ' ')}`)
  assert.ok(pause.reads < FILES, 'Pause ended the turn before all files were read')
  assert.match(pause.seen, /Paused from Crewdeck/)
  console.log('Stop and Pause work on a live turn.')
} finally {
  kill(server.pid)
}
