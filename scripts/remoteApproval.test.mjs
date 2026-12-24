// End-to-end check of "Approve from the browser": runs the real hook (a copy wired to OBSERVER_URL)
// with a PermissionRequest, decides from "the dashboard", and asserts the hook prints the decision.
// Use a throwaway server only: it turns the setting on.
//   OBSERVER_URL=http://127.0.0.1:4318 node scripts/remoteApproval.test.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

const BASE = process.env.OBSERVER_URL
if (!BASE || BASE.endsWith(':4317')) throw new Error('Set OBSERVER_URL to a throwaway server (not the live :4317)')
const TOKEN = process.env.OBSERVER_TOKEN ?? ''
const dir = mkdtempSync(join(tmpdir(), 'observer-hook-'))
copyFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'hook.mjs'), join(dir, 'hook.mjs'))
writeFileSync(join(dir, 'config.json'), JSON.stringify({ url: `${BASE}/api/events`, token: TOKEN }))

const put = body => fetch(`${BASE}/api/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify(body) })
const view = async id => (await (await fetch(`${BASE}/api/sessions?q=${id}`)).json()).items[0]
const full = async id => (await fetch(`${BASE}/api/approvals/${id}/input`)).json()
const decide = async (id, behavior, origin = BASE, seen) => fetch(`${BASE}/api/approvals/${id}/decide`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) }, body: JSON.stringify({ behavior, seen: seen ?? (await full(id)).hash })
})
const sleep = ms => new Promise(r => setTimeout(r, ms))

// The hook picks its wait from where it runs: default to a plain terminal so waits are short. OBSERVER_*: the hook would
// take OBSERVER_URL as its full address, and OBSERVER_DESK (set in a New Chat) keeps it from asking.
const termEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(OBSERVER_|VSCODE|ANTIGRAVITY|TERM_PROGRAM|CLAUDE_CODE_ENTRYPOINT)/i.test(k)))
function runHook(payload, { args = [], entrypoint = 'cli' } = {}) {
  const child = spawn(process.execPath, [join(dir, 'hook.mjs'), ...args], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...termEnv, CLAUDE_CODE_ENTRYPOINT: entrypoint } })
  let out = ''
  let err = ''
  child.stdout.on('data', d => { out += d })
  child.stderr.on('data', d => { err += d })
  child.stdin.end(JSON.stringify(payload))
  const started = Date.now()
  return new Promise(resolve => child.on('exit', code => resolve({ code, out, err, ms: Date.now() - started })))
}
const sendEvent = (sid, name, extra = {}) => fetch(`${BASE}/api/events`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-observer-token': TOKEN },
  body: JSON.stringify({ session_id: sid, cwd: 'C:\\Projects\\bookshop', transcript_path: '', permission_mode: 'default', hook_event_name: name, ...extra, _observer: { ts: Date.now(), runtime: 'claude-code', source: 'Antigravity', v: 4 } })
})
const replyTo = (sid, text, origin = BASE) => fetch(`${BASE}/api/sessions/${sid}/reply`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) }, body: JSON.stringify({ text })
})
async function waitingReply(sid) {
  for (let i = 0; i < 40; i++) {
    const v = await view(sid)
    if (v?.reply?.mode === 'now') return v
    await sleep(100)
  }
  throw new Error('session view never showed a reply box')
}

function request(sid) {
  return { session_id: sid, cwd: 'C:\\Projects\\bookshop', transcript_path: '', permission_mode: 'default', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'git push origin main' } }
}

async function waitingApproval(sid) {
  for (let i = 0; i < 40; i++) {
    const v = await view(sid)
    if (v?.openApproval?.until) return v.openApproval
    await sleep(100)
  }
  throw new Error('no browser-answerable openApproval on the session view')
}

try {
  // Off: the hook reports and returns at once, with no output.
  assert((await put({ remoteApproval: false })).ok)
  const off = await runHook(request(randomUUID()))
  assert.equal(off.code, 0)
  assert.equal(off.out, '')
  assert(off.ms < 5000, `hook took ${off.ms} ms with the setting off`)

  assert((await put({ remoteApproval: true, remoteApprovalSeconds: 20, remoteApprovalLong: true })).ok)

  // Desktop / Antigravity: waits until answered (1 hour); a terminal keeps the short wait.
  for (const [entrypoint, min, max] of [['claude-desktop', 3_500_000, 3_700_000], ['cli', 15_000, 25_000]]) {
    const sid = randomUUID()
    const hook = runHook(request(sid), { entrypoint })
    const ra = await waitingApproval(sid)
    const left = ra.until - Date.now()
    assert(left > min && left < max, `${entrypoint}: wait ${left} ms, expected ${min}–${max}`)
    assert((await decide(ra.id, 'allow')).ok)
    assert.equal(JSON.parse((await hook).out).hookSpecificOutput.decision.behavior, 'allow')
  }
  for (const behavior of ['allow', 'deny']) {
    const sid = randomUUID()
    const hook = runHook(request(sid))
    const ra = await waitingApproval(sid)
    assert.equal(ra.toolName, 'Bash')
    // Other websites and pages without an Origin are refused.
    assert.equal((await decide(ra.id, behavior, 'http://evil.example')).status, 403)
    assert.equal((await decide(ra.id, behavior, null)).status, 403)
    assert((await decide(ra.id, behavior)).ok, 'dashboard decision refused')
    assert.equal((await decide(ra.id, behavior)).status, 409, 'second decision accepted')
    const { code, out } = await hook
    assert.equal(code, 0)
    const decision = JSON.parse(out).hookSpecificOutput.decision
    assert.equal(decision.behavior, behavior)
    const v = await view(sid)
    assert.equal(v.openApproval, null)
    assert.notEqual(v.status, 'needs_approval')
  }

  // What is approved is what runs: the card gets the whole request, a list only when its line is all of it.
  const secret = 'API_TOKEN=$(echo${IFS}MARKER) npm test'
  const key = '-----BEGIN PRIVATE KEY-----'
  for (const [tool_name, tool_input, quick] of [
    ['Bash', { command: 'npm test', description: 'Run the tests' }, true],
    ['Bash', { command: secret }, false],
    ['Bash', { command: `echo ok # ${key}\nMARKER\n# ${key.replace('BEGIN', 'END')}` }, false],
    ['Bash', { command: 'npm test', dangerouslyDisableSandbox: true }, false],
    ['Bash', { command: `echo ${'x'.repeat(30_000)} MARKER` }, false],
    ['Write', { file_path: 'C:/a.txt', content: 'MARKER' }, false],
    ['Edit', { file_path: 'C:/a.txt', old_string: 'a', new_string: 'MARKER' }, false],
    ['mcp__web__post', { url: 'https://a.example', body: 'MARKER' }, false],
    ['mcp__web__post', { url: 'https://a.example', description: 'MARKER' }, false],
    ['Bash', { command: 'npm \u202Etset' }, false]
  ]) {
    const sid = randomUUID()
    const hook = runHook({ ...request(sid), tool_name, tool_input })
    const ra = await waitingApproval(sid)
    const f = await full(ra.id)
    assert.deepEqual(f.input, tool_input)
    assert.equal(ra.quick, quick ? f.hash : null, `quick: ${JSON.stringify(tool_input).slice(0, 80)}`)
    for (const seen of ['', 'x', null]) assert.equal((await fetch(`${BASE}/api/approvals/${ra.id}/decide`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ behavior: 'allow', seen }) })).status, 409, 'approved unseen')
    assert((await decide(ra.id, 'allow')).ok)
    assert.equal(JSON.parse((await hook).out).hookSpecificOutput.decision.behavior, 'allow')
    assert.equal((await fetch(`${BASE}/api/approvals/${ra.id}/input`)).status, 404, 'the original outlived the answer')
  }
  assert.equal((await fetch(`${BASE}/api/approvals/1/input`, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)

  // Deny with a reason: the words reach Claude; the stored copy is masked after hand-over.
  {
    const sid = randomUUID()
    const hook = runHook(request(sid))
    const ra = await waitingApproval(sid)
    const reason = 'Use a dry run first. token=abcdef1234567890'
    assert((await fetch(`${BASE}/api/approvals/${ra.id}/decide`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ behavior: 'deny', message: reason }) })).ok)
    const decision = JSON.parse((await hook).out).hookSpecificOutput.decision
    assert.deepEqual(decision, { behavior: 'deny', message: reason })
  }

  // AskUserQuestion: the answers go back inside the original, unmasked input.
  {
    const sid = randomUUID()
    const longPreview = `┌ mock ┐\n${'x'.repeat(3000)}`
    const questions = [
      { question: 'Which layout?', header: 'Layout', multiSelect: false, options: [{ label: 'Stacked', description: 'Preview on top', preview: longPreview }, { label: 'Side by side', description: 'Two columns' }] },
      { question: 'Which pages?', header: 'Pages', multiSelect: true, options: [{ label: 'Overview' }, { label: 'Approvals' }] }
    ]
    const hook = runHook({ ...request(sid), tool_name: 'AskUserQuestion', tool_input: { questions } })
    const ra = await waitingApproval(sid)
    assert.equal(ra.toolName, 'AskUserQuestion')
    assert.equal(ra.input.questions[1].question, 'Which pages?')
    const answers = { 'Which layout?': 'Stacked', 'Which pages?': 'Overview, my own words' }
    assert((await decide(ra.id, 'deny')).ok, 'plain deny refused for a question')
    const { out } = await hook
    const d = JSON.parse(out).hookSpecificOutput.decision
    assert.equal(d.behavior, 'deny')
    // and a fresh one answered
    const sid2 = randomUUID()
    const hook2 = runHook({ ...request(sid2), tool_name: 'AskUserQuestion', tool_input: { questions } })
    const ra2 = await waitingApproval(sid2)
    assert.equal((await fetch(`${BASE}/api/approvals/${ra2.id}/decide`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ behavior: 'deny', answers }) })).status, 400, 'answers with deny accepted')
    assert((await fetch(`${BASE}/api/approvals/${ra2.id}/decide`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ behavior: 'allow', answers, seen: (await full(ra2.id)).hash }) })).ok)
    const d2 = JSON.parse((await hook2).out).hookSpecificOutput.decision
    assert.equal(d2.behavior, 'allow')
    assert.deepEqual(d2.updatedInput.answers, answers)
    assert.equal(d2.updatedInput.questions[0].options[0].preview, longPreview, 'question input was altered')
  }

  // Answered in Claude Code (the tool ran): the hook stops waiting, with no output.
  const sid = randomUUID()
  const hook = runHook(request(sid))
  await waitingApproval(sid)
  await fetch(`${BASE}/api/events`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-observer-token': TOKEN }, body: JSON.stringify({ ...request(sid), hook_event_name: 'PostToolUse', tool_use_id: 'toolu_x', tool_response: {}, _observer: { ts: Date.now(), runtime: 'claude-code', v: 2 } }) })
  const gone = await hook
  assert.equal(gone.out, '')
  assert(gone.ms < 10_000, `hook kept waiting ${gone.ms} ms after the prompt was answered`)
  console.log('Remote approval check passed.')

  // Reply from the browser: the Stop hook in --wake mode.
  const stop = sid => ({ session_id: sid, cwd: 'C:\\Projects\\bookshop', transcript_path: '', hook_event_name: 'Stop', stop_hook_active: false })
  {
    // Off: exits at once, wakes nothing.
    assert((await put({ replyFromBrowser: false })).ok)
    const sid = randomUUID()
    await sendEvent(sid, 'SessionStart', { source: 'startup' })
    const off = await runHook(stop(sid), { args: ['--wake'] })
    assert.equal(off.code, 0)
    assert(off.ms < 5000, `wake hook took ${off.ms} ms with the setting off`)
    assert.equal((await replyTo(sid, 'hello')).status, 409)
  }
  assert((await put({ replyFromBrowser: true })).ok)
  {
    const sid = randomUUID()
    await sendEvent(sid, 'SessionStart', { source: 'startup' })
    await sendEvent(sid, 'UserPromptSubmit', { prompt: 'first prompt' })
    await sendEvent(sid, 'Stop', { stop_hook_active: false })
    const hook = runHook(stop(sid), { args: ['--wake'] })
    await waitingReply(sid)
    assert.equal((await replyTo(sid, 'hi', 'http://evil.example')).status, 403)
    assert.equal((await replyTo(sid, '   ')).status, 400)
    const text = 'Please also update the README. token=abcdef1234567890'
    assert((await replyTo(sid, text)).ok, 'reply refused')
    const woke = await hook
    assert.equal(woke.code, 2, 'wake hook did not exit 2')
    assert(woke.err.includes(text), 'reply text missing from stderr')
    const v = await view(sid)
    assert.equal(v.status, 'thinking')
    // Claude works on the reply: the box stays, in queue mode.
    assert.equal(v.reply?.mode, 'queue')
    assert.equal(v.reply.queued, null)
    assert(v.lastPrompt.startsWith('Please also update the README.') && !v.lastPrompt.includes('abcdef1234567890'), 'stored prompt not masked')
    // Conversation: the IDE prompt, then the dashboard reply below it.
    const msgs = (await (await fetch(`${BASE}/api/sessions/${sid}`)).json()).messages
    assert.deepEqual(msgs.map(m => [m.role, m.via]), [['user', 'ide'], ['user', 'observer']])
    assert(!msgs[1].text.includes('abcdef1234567890'), 'conversation not masked')

    // Queue two replies mid-turn: they wait, then the next Stop hook delivers both at once.
    assert((await replyTo(sid, 'queued one')).ok)
    assert((await replyTo(sid, 'queued two')).ok)
    assert.equal((await view(sid)).reply.queued, 'queued one\n\nqueued two')
    await sendEvent(sid, 'Stop', { stop_hook_active: false })
    const next = await runHook(stop(sid), { args: ['--wake'] })
    assert.equal(next.code, 2, 'queued reply did not wake')
    assert(next.err.includes('queued one\n\nqueued two'), 'queued replies missing from stderr')
    assert(next.ms < 6000, `queued reply took ${next.ms} ms`)
    assert.equal((await view(sid)).reply.queued, null)

    // Cancel a queued reply.
    assert((await replyTo(sid, 'never mind')).ok)
    assert((await fetch(`${BASE}/api/sessions/${sid}/reply`, { method: 'DELETE', headers: { origin: BASE } })).ok)
    assert.equal((await view(sid)).reply.queued, null)
    assert.equal((await fetch(`${BASE}/api/sessions/${sid}/reply`, { method: 'DELETE', headers: { origin: 'http://evil.example' } })).status, 403)
  }
  {
    // A new prompt typed in Claude Code ends the hook's wait; a reply then queues for the next turn end.
    const sid = randomUUID()
    await sendEvent(sid, 'SessionStart', { source: 'startup' })
    await sendEvent(sid, 'Stop', { stop_hook_active: false })
    const hook = runHook(stop(sid), { args: ['--wake'] })
    await waitingReply(sid)
    await sendEvent(sid, 'UserPromptSubmit', { prompt: 'typed in Claude Code' })
    const cancelled = await hook
    assert.equal(cancelled.code, 0)
    assert(cancelled.ms < 10_000, `wake hook kept waiting ${cancelled.ms} ms after a new prompt`)
    assert.equal((await view(sid)).reply?.mode, 'queue')
  }
  {
    // A session whose hook never registered (no --wake entry) gets no box and no queue.
    const sid = randomUUID()
    await sendEvent(sid, 'SessionStart', { source: 'startup' })
    await sendEvent(sid, 'UserPromptSubmit', { prompt: 'working' })
    assert.equal((await view(sid)).reply, null)
    assert.equal((await replyTo(sid, 'hello')).status, 409)
  }
  console.log('Reply from the browser check passed.')
} finally {
  await put({ remoteApproval: false, replyFromBrowser: false }).catch(() => {})
  rmSync(dir, { recursive: true, force: true })
}
