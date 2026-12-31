// Reducer check without a server: real hook payloads go through the Claude Code adapter and the reducer
// (server/utils/ingest.ts) into a throwaway SQLite file, and the resulting state is asserted.
// Run: node scripts/reducer.test.mjs   (part of npm test; no network, no Claude calls, ~1 s)
// Covers event → state only. The timers (Unresponsive, Idle, missed SubagentStop) live in server/plugins/observer.ts
// and are checked by `replay.mjs --check` against a running server.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { createJiti } from 'jiti' // shortcut: jiti comes with Nuxt, not package.json; add it as a devDependency if Nuxt drops it

const root = resolve(import.meta.dirname, '..')
const dataDir = mkdtempSync(join(tmpdir(), 'obs-reducer-'))
process.env.OBSERVER_DATA_DIR = dataDir
process.env.OBSERVER_SPOOL_DIR = dataDir
const jiti = createJiti(join(root, 'x.mjs'), { alias: { '#shared': join(root, 'shared') } })

// Nitro auto-imports every export of server/utils (and h3's helpers): do the same, never replacing a real global.
globalThis.createError ??= o => Object.assign(new Error(o?.statusMessage ?? 'error'), o)
for (const f of readdirSync(join(root, 'server/utils')).filter(f => f.endsWith('.ts'))) {
  const mod = await jiti.import(join(root, 'server/utils', f))
  for (const [k, v] of Object.entries(mod)) if (!(k in globalThis)) globalThis[k] = v
}
const { ingestRaw } = await jiti.import(join(root, 'server/utils/ingest.ts'))
const { useDb } = await jiti.import(join(root, 'server/utils/db.ts'))
const { saveSettings } = await jiti.import(join(root, 'server/utils/settings.ts'))
saveSettings({ windowsAlerts: false }) // a status change must not pop a real Windows toast

const db = useDb()
let clock = Date.now()
const CWD = 'C:/Projects/reducer-demo'
let failed = 0

function hook(sid, name, extra = {}, ts = ++clock) {
  return ingestRaw({ session_id: sid, cwd: CWD, transcript_path: null, hook_event_name: name, ...extra, _observer: { ts, runtime: 'claude-code', source: 'Terminal', v: 11 } })
}
const session = sid => db.prepare('SELECT * FROM sessions WHERE id = ?').get(sid)
const subagents = sid => db.prepare('SELECT * FROM agents WHERE session_id = ? AND is_main = 0').all(sid)
function check(name, fn) {
  try { fn(); console.log(`ok   ${name}`) } catch (err) { failed++; console.log(`FAIL ${name}\n     ${err.message.split('\n').join('\n     ')}`) }
}

check('start → Your turn; prompt → Thinking, secret masked', () => {
  hook('a', 'SessionStart', { source: 'startup' })
  assert.equal(session('a').status, 'your_turn')
  hook('a', 'UserPromptSubmit', { prompt: 'use key sk-ant-api03-abcdefghijklmnop please' })
  const s = session('a')
  assert.equal(s.status, 'thinking')
  assert.ok(!s.last_prompt.includes('abcdefghijklmnop'), `prompt not masked: ${s.last_prompt}`)
})

check('tool start → Running tool; tool end → Thinking', () => {
  hook('a', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' }, tool_use_id: 't1' })
  assert.equal(session('a').status, 'running_tool')
  hook('a', 'PostToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' }, tool_use_id: 't1', tool_response: { stdout: '' } })
  assert.equal(session('a').status, 'thinking')
})

check('TodoWrite fills the task list (n of m)', () => {
  const todos = [{ content: 'one', status: 'completed', activeForm: 'Doing one' }, { content: 'two', status: 'in_progress', activeForm: 'Doing two' }, { content: 'three', status: 'pending', activeForm: 'Doing three' }]
  hook('a', 'PreToolUse', { tool_name: 'TodoWrite', tool_input: { todos }, tool_use_id: 't2' })
  hook('a', 'PostToolUse', { tool_name: 'TodoWrite', tool_input: { todos }, tool_use_id: 't2', tool_response: {} })
  const rows = db.prepare('SELECT status FROM tasks WHERE session_id = ?').all('a')
  assert.equal(rows.length, 3)
  assert.equal(rows.filter(r => r.status === 'completed').length, 1)
})

check('permission request → Needs approval; the tool then runs → approval resolved', () => {
  hook('a', 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm x' } })
  assert.equal(session('a').status, 'needs_approval')
  hook('a', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm x' }, tool_use_id: 't3' })
  hook('a', 'PostToolUse', { tool_name: 'Bash', tool_input: { command: 'rm x' }, tool_use_id: 't3', tool_response: {} })
  assert.equal(session('a').status, 'thinking')
  const open = db.prepare('SELECT COUNT(*) AS n FROM approvals WHERE session_id = ? AND resolved_at IS NULL').get('a').n
  assert.equal(open, 0)
})

check('New Chat: a parallel tool call ending leaves the open question; its own call closes it', () => {
  const question = { tool_name: 'AskUserQuestion', tool_input: { questions: [] }, tool_use_id: 'q1' }
  const other = { tool_name: 'Read', tool_input: { file_path: 'C:/x' }, tool_use_id: 'p1' }
  const open = () => db.prepare('SELECT tool_name FROM approvals WHERE session_id = ? AND resolved_at IS NULL').all('par').map(r => r.tool_name)
  hook('par', 'UserPromptSubmit', { prompt: 'go' })
  hook('par', 'PreToolUse', question)
  applyEvent({ runtime: 'claude-code', kind: 'approval.requested', rawKind: 'can_use_tool', ts: ++clock, sessionId: 'par', agentId: null, cwd: CWD, tool: { id: 'q1', name: 'AskUserQuestion', summary: null, input: { questions: [] } }, decisionId: 'req-par', desk: true, raw: {} })
  hook('par', 'PreToolUse', other)
  hook('par', 'PostToolUse', { ...other, tool_response: {} })
  hook('par', 'Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use AskUserQuestion' })
  assert.deepEqual(open(), ['AskUserQuestion'])
  assert.equal(session('par').status, 'needs_approval')
  hook('par', 'PostToolUse', { ...question, tool_response: {} })
  assert.deepEqual(open(), [])
  assert.equal(session('par').status, 'thinking')
})

check('Stop → Your turn, turns + 1; an event over 2 s older afterwards does not change status', () => {
  const before = session('a').turns
  const stopTs = ++clock
  hook('a', 'Stop', { last_assistant_message: 'done' }, stopTs)
  assert.equal(session('a').status, 'your_turn')
  assert.equal(session('a').turns, before + 1)
  hook('a', 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: 'x' }, tool_use_id: 't-late' }, stopTs - 5000) // the reducer allows 2 s of clock skew
  assert.equal(session('a').status, 'your_turn')
})

check('subagent: Agent call → Waiting on subagent; SubagentStart/Stop → working → completed', () => {
  hook('b', 'SessionStart', { source: 'startup' })
  hook('b', 'UserPromptSubmit', { prompt: 'explore' })
  hook('b', 'PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'Explore', description: 'look around', prompt: 'p' }, tool_use_id: 'ta' })
  assert.equal(session('b').status, 'waiting_subagent')
  hook('b', 'SubagentStart', { agent_id: 'ag1', agent_type: 'Explore' })
  assert.equal(subagents('b').length, 1)
  assert.equal(subagents('b')[0].status, 'working')
  assert.equal(subagents('b')[0].type, 'Explore')
  hook('b', 'SubagentStop', { agent_id: 'ag1', agent_type: 'Explore', last_assistant_message: 'found it' })
  assert.equal(subagents('b')[0].status, 'completed')
})

check('empty agent_type (internal agent) is ignored', () => {
  hook('b', 'SubagentStart', { agent_id: 'ag-internal', agent_type: '' })
  assert.equal(subagents('b').length, 1)
})

check('background subagent: Stop while it works → Waiting on subagent; its SubagentStop → Your turn', () => {
  hook('c', 'SessionStart', { source: 'startup' })
  hook('c', 'UserPromptSubmit', { prompt: 'bg' })
  hook('c', 'PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'general-purpose', description: 'bg job', prompt: 'p', run_in_background: true }, tool_use_id: 'tb' })
  hook('c', 'SubagentStart', { agent_id: 'ag2', agent_type: 'general-purpose' })
  hook('c', 'PostToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'general-purpose', description: 'bg job', prompt: 'p' }, tool_use_id: 'tb', tool_response: { status: 'async_launched', agentId: 'ag2' } })
  hook('c', 'Stop', { last_assistant_message: 'launched' })
  assert.equal(session('c').status, 'waiting_subagent')
  hook('c', 'SubagentStop', { agent_id: 'ag2', agent_type: 'general-purpose', last_assistant_message: 'bg done' })
  assert.equal(session('c').status, 'your_turn')
})

check('interrupted tool → Your turn "Interrupted"', () => {
  hook('d', 'SessionStart', { source: 'startup' })
  hook('d', 'UserPromptSubmit', { prompt: 'go' })
  hook('d', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'sleep 9' }, tool_use_id: 'ti' })
  hook('d', 'PostToolUseFailure', { tool_name: 'Bash', tool_input: { command: 'sleep 9' }, tool_use_id: 'ti', error: 'interrupted', is_interrupt: true })
  assert.equal(session('d').status, 'your_turn')
  assert.match(session('d').status_detail ?? '', /Interrupted/)
})

check('StopFailure → Failed with the error; SessionEnd → Ended with the reason', () => {
  hook('e', 'SessionStart', { source: 'startup' })
  hook('e', 'UserPromptSubmit', { prompt: 'go' })
  hook('e', 'StopFailure', { error: 'rate_limit' })
  assert.equal(session('e').status, 'failed')
  assert.match(`${session('e').failure_reason} ${session('e').status_detail}`, /rate_limit/)
  hook('e', 'SessionEnd', { reason: 'logout' })
  assert.equal(session('e').status, 'ended')
  assert.equal(session('e').end_reason, 'logout')
})

check('compaction: shown while it runs, then Your turn after /compact, the same turn after an automatic one', () => {
  hook('k', 'SessionStart', { source: 'startup' })
  hook('k', 'UserPromptSubmit', { prompt: 'go' })
  hook('k', 'StopFailure', { error: 'invalid_request' })
  hook('k', 'PreCompact', { trigger: 'manual' })
  assert.deepEqual([session('k').status, session('k').status_detail], ['thinking', 'Compacting (/compact)'])
  hook('k', 'Notification', { notification_type: 'idle_prompt', message: 'waiting' })
  assert.equal(session('k').status, 'thinking', 'not Your turn while it runs')
  hook('k', 'SessionStart', { source: 'compact' })
  assert.deepEqual([session('k').status, session('k').status_detail, session('k').failure_reason], ['your_turn', null, null])
  hook('k', 'UserPromptSubmit', { prompt: 'on' })
  hook('k', 'PreCompact', { trigger: 'auto' })
  assert.equal(session('k').status_detail, 'Compacting')
  hook('k', 'SessionStart', { source: 'compact' })
  assert.deepEqual([session('k').status, session('k').status_detail], ['thinking', null])
  hook('k', 'PreCompact', { trigger: 'auto', agent_id: 'agk', agent_type: 'general-purpose' })
  assert.equal(session('k').status_detail, null, "a subagent's own compaction is not the session's")
})

check('Notification: permission_prompt → Needs approval, kept by a later idle_prompt; idle_prompt → Your turn', () => {
  hook('f', 'SessionStart', { source: 'startup' })
  hook('f', 'UserPromptSubmit', { prompt: 'go' })
  hook('f', 'Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission' })
  assert.equal(session('f').status, 'needs_approval')
  hook('f', 'Notification', { notification_type: 'idle_prompt', message: 'waiting' })
  assert.equal(session('f').status, 'needs_approval')
  hook('g', 'SessionStart', { source: 'startup' })
  hook('g', 'UserPromptSubmit', { prompt: 'go' })
  hook('g', 'Notification', { notification_type: 'idle_prompt', message: 'waiting' })
  assert.equal(session('g').status, 'your_turn')
})

const { buildSessionView, liveSessionIds, feedEvents } = await jiti.import(join(root, 'server/utils/views.ts'))
check('a claude started by a New Chat in its shell: recorded, off the live views; the New Chat itself stays', () => {
  const desk = (sid, name, extra) => ingestRaw({ session_id: sid, cwd: CWD, transcript_path: null, hook_event_name: name, ...extra, _observer: { ts: ++clock, runtime: 'claude-code', source: 'Desk', v: 15 } })
  applyEvent({ runtime: 'claude-code', kind: 'session.started', rawKind: 'desk.start', ts: ++clock, sessionId: 'mine', agentId: null, cwd: CWD, source: 'Desk', raw: {} })
  desk('mine', 'SessionStart', { source: 'startup' })
  desk('mine', 'UserPromptSubmit', { prompt: 'go' })
  desk('cleared', 'SessionStart', { source: 'clear' })
  desk('nested', 'UserPromptSubmit', { prompt: 'try it' }) // its hooks run side by side: this one can come first
  desk('nested', 'SessionStart', { source: 'startup' })
  desk('nested', 'Stop', { last_assistant_message: 'done' })
  assert.deepEqual(['mine', 'cleared', 'nested'].map(s => session(s).source), ['Desk', 'Desk', 'Nested'])
  const live = liveSessionIds()
  assert.deepEqual(['mine', 'cleared', 'nested'].map(s => live.includes(s)), [true, true, false])
  const inFeed = sid => feedEvents({ limit: 500 }).some(e => e.sessionId === sid)
  assert.deepEqual([inFeed('mine'), inFeed('nested')], [true, false])
  assert.equal(session('nested').turns, 1, 'still counted')
})
const bg = sid => buildSessionView(sid).backgroundTasks.map(t => `${t.kind}:${t.id}:${t.label}`)
check('background shell task: listed after the turn ends, gone after its task-notification', () => {
  hook('h', 'SessionStart', { source: 'startup' })
  hook('h', 'UserPromptSubmit', { prompt: 'run the benchmark' })
  hook('h', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'bash watch10.sh', run_in_background: true }, tool_use_id: 'tw' })
  hook('h', 'PostToolUse', { tool_name: 'Bash', tool_input: { command: 'bash watch10.sh', run_in_background: true }, tool_use_id: 'tw', tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bmtdxy89s', backgroundOutputPath: 'x' } })
  hook('h', 'Stop', { last_assistant_message: 'waiting for the run' })
  assert.equal(session('h').status, 'your_turn')
  assert.deepEqual(bg('h'), ['shell:bmtdxy89s:bash watch10.sh'])
  hook('h', 'UserPromptSubmit', { prompt: '<task-notification>\n<task-id>bmtdxy89s</task-id>\n<status>completed</status>\n<summary>Background command completed (exit code 0)</summary>\n</task-notification>' })
  assert.equal(session('h').status, 'thinking')
  assert.deepEqual(bg('h'), [])
})

check('Monitor: a progress event keeps it, TaskStop ends it; a command moved to the background after its timeout counts too', () => {
  hook('i', 'SessionStart', { source: 'startup' })
  hook('i', 'UserPromptSubmit', { prompt: 'watch logs' })
  hook('i', 'PostToolUse', { tool_name: 'Monitor', tool_input: { command: 'tail -f x', description: 'login requests' }, tool_use_id: 'tm', tool_response: { taskId: 'b8tqdok4k', timeoutMs: 1800000, persistent: false } })
  hook('i', 'PostToolUse', { tool_name: 'Bash', tool_input: { command: 'slow thing', description: 'Slow check' }, tool_use_id: 'ts', tool_response: { stdout: '', backgroundTaskId: 'bmk1wnbsb', timedOutAfterMs: 120000 } })
  hook('i', 'UserPromptSubmit', { prompt: '<task-notification> <task-id>b8tqdok4k</task-id> <summary>Monitor event</summary> <event>10:13:09 GET /health 200</event> </task-notification>' })
  assert.deepEqual(bg('i').sort(), ['monitor:b8tqdok4k:login requests', 'shell:bmk1wnbsb:Slow check'])
  hook('i', 'PostToolUse', { tool_name: 'TaskStop', tool_input: { task_id: 'b8tqdok4k' }, tool_use_id: 'tx', tool_response: { message: 'Successfully stopped task', task_id: 'b8tqdok4k' } })
  assert.deepEqual(bg('i'), ['shell:bmk1wnbsb:Slow check'])
  hook('i', 'SessionEnd', { reason: 'other' })
  assert.deepEqual(bg('i'), [])
})

check("Claude Desktop's plan: items fill the task list, advance moves to the next step", () => {
  const plan = (tool_input, id) => hook('p', 'PostToolUse', { tool_name: 'mcp__ccd_turn__update_plan', tool_input, tool_use_id: id, tool_response: {} })
  const states = () => db.prepare('SELECT status FROM tasks WHERE session_id = ? ORDER BY position').all('p').map(r => r.status)
  hook('p', 'UserPromptSubmit', { prompt: 'go' })
  plan({ intro: 'x', items: [{ content: 'one', status: 'in_progress' }, { content: 'two', status: 'pending' }] }, 'p1')
  assert.deepEqual(states(), ['in_progress', 'pending'])
  plan({ advance: true }, 'p2')
  assert.deepEqual(states(), ['completed', 'in_progress'])
  plan({ advance: true }, 'p3')
  assert.deepEqual(states(), ['completed', 'completed'])
  plan({ items: [1, 2, 3, 4].map(n => ({ content: `s${n}`, status: n === 1 ? 'in_progress' : 'pending' })) }, 'p4')
  plan({ done: [1, 2], start: 3 }, 'p5')
  assert.deepEqual(states(), ['completed', 'completed', 'in_progress', 'pending'])
})

{
  // Not in the temp folder: that one is left out on purpose.
  const out = mkdtempSync(join(root, 'node_modules', '.obs-assets-'))
  try {
    const { promptFolders, recordPromptFolders } = globalThis
    check('folders named in a prompt: found with trailing punctuation or quotes; drives, home and temp left out', () => {
      const fwd = out.replace(/\\/g, '/')
      assert.deepEqual(promptFolders([`put the assets inside ${out}, please`, `also "${out}".`]), [fwd])
      assert.deepEqual(promptFolders([`C:\\ and ${homedir()} and ${dataDir} and https://x.y/c/z and ${out}-missing`]), [])
    })
    mkdirSync(join(out, 'char'))
    for (const f of ['old.glb', 'char/new.glb', 'char/new.blend', 'char/new.blend1']) writeFileSync(join(out, f), 'x')
    hook('f', 'UserPromptSubmit', { prompt: `make a model in ${out}` })
    utimesSync(join(out, 'old.glb'), new Date(clock - 60_000), new Date(clock - 60_000))
    for (const f of ['new.glb', 'new.blend', 'new.blend1']) utimesSync(join(out, 'char', f), new Date(clock + 50), new Date(clock + 50))
    await recordPromptFolders('f', 'f', clock + 100, 'Bash')
    await recordPromptFolders('f', 'f', clock + 200, 'Bash')
    check('files a script made in that folder since the prompt are recorded once; older ones and other types are not', () => {
      const names = db.prepare('SELECT path FROM files_changed WHERE session_id = ?').all('f').map(r => r.path.split('/').pop()).sort()
      assert.deepEqual(names, ['new.blend', 'new.glb'])
    })
  } finally { rmSync(out, { recursive: true, force: true }) }
}

{
  const { readTranscriptChat, readTranscriptImage } = await jiti.import(join(root, 'server/adapters/claude-code/chat.ts'))
  const file = join(dataDir, 'chat.jsonl')
  const use = (id, name, input) => JSON.stringify({ type: 'assistant', uuid: id, timestamp: new Date().toISOString(), message: { content: [{ type: 'tool_use', id, name, input }] } })
  const image = (id, text) => JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from(text).toString('base64') } }] }] } })
  const PLAN = 'mcp__ccd_turn__update_plan'
  // "é" before the pictures: positions are bytes, not characters. The second part arrives after the first read.
  writeFileSync(file, [use('r1', 'Read', { file_path: 'é.png' }), image('r1', 'first'), use('q1', PLAN, { items: [{ content: 'one', status: 'in_progress' }, { content: 'two', status: 'pending' }] })].join('\n') + '\n')
  readTranscriptChat(file)
  writeFileSync(file, [use('r2', 'Read', { file_path: 'é.png' }), image('r2', 'second'), use('q2', PLAN, { advance: true }), use('q3', PLAN, { done: [1], start: 2 })].join('\n') + '\n', { flag: 'a' })
  check('chat: a tool result says how many pictures it has and each is read back; the plan shows as todos', () => {
    const items = readTranscriptChat(file)
    assert.equal(items.find(i => i.key === 'r2').result.images, 1)
    assert.equal(String(readTranscriptImage(file, 'r1', 0).data), 'first')
    assert.equal(String(readTranscriptImage(file, 'r2', 0).data), 'second')
    assert.equal(readTranscriptImage(file, 'r2', 1), null)
    assert.equal(readTranscriptImage(file, 'nope', 0), null)
    assert.deepEqual(items.find(i => i.key === 'q1').input.todos.map(t => t.status), ['in_progress', 'pending'])
    for (const k of ['q2', 'q3']) assert.deepEqual(items.find(i => i.key === k).input.todos.map(t => t.status), ['completed', 'in_progress'])
  })
}

{
  const { readTranscriptChat } = await jiti.import(join(root, 'server/adapters/claude-code/chat.ts'))
  const file = join(dataDir, 'answers.jsonl')
  const q = { question: 'Keep it?', header: 'Keep', options: [{ label: 'Yes', description: 'As it is' }, { label: 'No' }] }
  const lines = (id, toolUseResult, is_error) => [
    JSON.stringify({ type: 'assistant', uuid: id, message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: [q] } }] } }),
    JSON.stringify({ type: 'user', toolUseResult, message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'x', is_error }] } })]
  writeFileSync(file, [...lines('a1', { questions: [q], answers: { 'Keep it?': 'Yes' } }), ...lines('a2', 'Error: declined', true)].join('\n') + '\n')
  check('chat: an answered question carries your answer and the options; a declined one does not', () => {
    const [a, b] = readTranscriptChat(file)
    assert.deepEqual(a.answers, [{ header: 'Keep', question: 'Keep it?', answer: 'Yes', options: [{ label: 'Yes', description: 'As it is' }, { label: 'No', description: null }] }])
    assert.equal(b.answers, undefined)
  })
}

check('usage limits: an idle terminal\'s old status line never lowers the stored %; a new window does', () => {
  const H = 3600_000
  const reading = (five, fiveReset, week, at) => ({ fiveHour: five === null ? null : { usedPct: five, resetsAt: fiveReset }, sevenDay: { usedPct: week, resetsAt: 100 * H }, models: [], at })
  const real = { ...reading(94, 10 * H, 60, 1), models: [{ name: 'Fable', usedPct: 5, resetsAt: 100 * H }] }
  assert.deepEqual(mergeStatusLimits(real, reading(85, 10 * H, 55, 2)), real)
  assert.deepEqual(mergeStatusLimits(real, reading(99, 5 * H, 60, 2)), real)
  assert.deepEqual(mergeStatusLimits(real, reading(null, 0, 60, 2)), real)
  assert.deepEqual(mergeStatusLimits(real, reading(96, 10 * H, 60, 2)), { ...real, fiveHour: { usedPct: 96, resetsAt: 10 * H }, at: 2 })
  // The usage warning: once when a window passes the mark, again only in the next window.
  const at = (five, reset) => ({ fiveHour: { usedPct: five, resetsAt: reset }, sevenDay: { usedPct: 95, resetsAt: 100 * H }, models: [{ name: 'Opus', usedPct: 10, resetsAt: 100 * H }], at: 1 })
  const names = (a, b, p = 90) => limitsReached(a, b, p, H).map(x => x.name).join()
  assert.equal(names(null, at(95, 5 * H)), '5h,week'); assert.equal(names(at(80, 5 * H), at(91, 5 * H)), '5h')
  assert.equal(names(at(91, 5 * H), at(97, 5 * H)), ''); assert.equal(names(at(97, 5 * H), at(92, 10 * H)), '5h')
  assert.equal(names(null, at(95, 5 * H), 0), ''); assert.equal(names(null, at(95, 0.5 * H)), 'week')
  assert.equal(mergeStatusLimits(real, reading(3, 15 * H, 60, 2)).fiveHour.usedPct, 3)
})

check('usage limits: after a free reset an old higher status line does not replace the exact %, until that window ends', () => {
  const H = 3600_000
  const exact = { fiveHour: { usedPct: 86, resetsAt: 10 * H, exact: true }, sevenDay: { usedPct: 8.9, resetsAt: 100 * H, exact: true }, models: [], at: 1 }
  const old = { fiveHour: { usedPct: 90, resetsAt: 10 * H }, sevenDay: { usedPct: 77, resetsAt: 100 * H }, models: [], at: 2 }
  assert.deepEqual(mergeStatusLimits(exact, old), exact)
  const later = mergeStatusLimits(exact, { ...old, fiveHour: { usedPct: 3, resetsAt: 15 * H }, at: 11 * H })
  assert.equal(later.fiveHour.usedPct, 3)
  assert.equal(later.sevenDay.usedPct, 8.9)
})

check('project id = forward-slash cwd, lowercased except on Linux', () => {
  assert.equal(session('a').project_id, process.platform === 'linux' ? CWD : CWD.toLowerCase())
})

{
  const { distinctColor } = await jiti.import(join(root, 'server/utils/palette.ts'))
  check('a new project gets an automatic #rrggbb colour; 12 automatic colours keep their hues apart', () => {
    assert.match(db.prepare('SELECT color FROM projects WHERE id = ?').get(projectIdFor(CWD)).color ?? '', /^#[0-9a-f]{6}$/)
    const hueOf = (hex) => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      const max = Math.max(r, g, b), d = max - Math.min(r, g, b)
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
      return (h * 60 + 360) % 360
    }
    const used = []
    for (let i = 0; i < 12; i++) used.push(distinctColor(used, 10))
    const hues = used.map(hueOf)
    for (let i = 0; i < hues.length; i++) for (let j = 0; j < i; j++) {
      const gap = Math.min(Math.abs(hues[i] - hues[j]), 360 - Math.abs(hues[i] - hues[j]))
      assert.ok(gap >= 20, `${used[i]} and ${used[j]} are only ${gap.toFixed(0)}° apart`)
    }
  })
}

{
  const { withAttachedFiles, splitSentFiles, repliesDir } = await jiti.import(join(root, 'server/utils/files.ts'))
  check('files sent with a New Chat message: paths for Claude, files again in the conversation, only from replies/', () => {
    const spool = process.env.OBSERVER_SPOOL_DIR
    process.env.OBSERVER_SPOOL_DIR = join(dataDir, 'spool')
    try {
      mkdirSync(join(repliesDir(), 'ab12'), { recursive: true })
      writeFileSync(join(repliesDir(), 'ab12', 'my shot.png'), 'x')
      const ref = 'replies/ab12/my shot.png'
      assert.deepEqual(splitSentFiles(withAttachedFiles(' look ', [ref])), { text: 'look', attachments: [{ ref, name: 'my shot.png', kind: 'image' }] })
      assert.equal(splitSentFiles(withAttachedFiles('', [ref])).text, 'See the attached file.')
      assert.equal(withAttachedFiles(' hi ', undefined), 'hi')
      assert.equal(withAttachedFiles('', []), '')
      for (const bad of ['replies/ab12/gone.png', 'uploads/ab12/my shot.png', 'replies/../x']) assert.throws(() => withAttachedFiles('x', [bad]))
      assert.throws(() => withAttachedFiles('x', Array(11).fill(ref)))
    } finally {
      if (spool === undefined) delete process.env.OBSERVER_SPOOL_DIR
      else process.env.OBSERVER_SPOOL_DIR = spool
    }
  })
}

{
  const { USED_SESSION_SQL } = await jiti.import(join(root, 'server/utils/views.ts'))
  const listed = sid => !!db.prepare(`SELECT 1 FROM sessions s WHERE s.id = ? AND ${USED_SESSION_SQL}`).get(sid)
  {
    // Open before Crewdeck started, so no hook has reported them (server/utils/openSessions.ts).
    const { readOpenSessions } = await jiti.import(join(root, 'server/adapters/claude-code/open.ts'))
    const claudeDir = join(dataDir, 'claude')
    const folder = join(claudeDir, 'projects', 'C--Projects-reducer-demo')
    mkdirSync(folder, { recursive: true })
    const now = Date.now()
    const at = (id, minutesAgo) => {
      const file = join(folder, `${id}.jsonl`)
      writeFileSync(file, `${JSON.stringify({ type: 'ai-title', aiTitle: `Title ${id}` })}\n`)
      utimesSync(file, new Date(now - minutesAgo * 60_000), new Date(now - minutesAgo * 60_000))
    }
    at('open-busy', 1)
    at('open-idle', 5)
    at('open-old', 300)
    hook('open-known', 'SessionStart', { source: 'startup' })
    hook('open-known', 'UserPromptSubmit', { prompt: 'hello' })
    const startedAt = now - 600 * 60_000
    const row = (sessionId, status, extra = {}) => ({ pid: 1, cwd: 'C:\\Projects\\reducer-demo', kind: 'interactive', startedAt, sessionId, status, ...extra })
    const list = readOpenSessions(claudeDir, JSON.stringify([row('open-busy', 'busy'), row('open-idle', 'idle'), row('open-old', 'idle'), row('open-new', 'idle', { startedAt: now }),
      row('open-known', 'idle'), row('open-gone', 'busy', { pid: undefined }), row('open-check', 'busy', { cwd: '/tmp/the-observer-limits' }), { nonsense: true }]))
    const added = addOpenSessions(list, now)

    check('sessions open before Crewdeck started are on the board, with their real status, title and times', () => {
      assert.deepEqual(['open-busy', 'open-idle', 'open-old', 'open-new'].map(id => session(id)?.status), ['thinking', 'your_turn', 'idle', 'your_turn'])
      assert.equal(session('open-busy').title, 'Title open-busy')
      assert.equal(session('open-idle').started_at, startedAt)
      assert.equal(session('open-idle').last_event_at, now - 5 * 60_000)
      assert.equal(session('open-idle').project_id, session('a').project_id)
      assert.ok(liveSessionIds().includes('open-old'))
    })
    check('open sessions: one the hooks reported keeps its state; one with no process, our own check and junk are left out', () => {
      assert.equal(added, 4)
      assert.equal(session('open-known').status, 'thinking')
      for (const id of ['open-gone', 'open-check']) assert.equal(session(id), undefined)
      assert.deepEqual(readOpenSessions(claudeDir, '{}'), [])
    })
    check('open sessions: the next hook event goes on from there', () => {
      hook('open-idle', 'UserPromptSubmit', { prompt: 'go on' })
      assert.equal(session('open-idle').status, 'thinking')
      assert.equal(db.prepare("SELECT COUNT(*) n FROM agents WHERE session_id = 'open-idle'").get().n, 1)
      hook('open-idle', 'SessionEnd', { reason: 'exit' })
      assert.equal(session('open-idle').status, 'ended')
    })
  }

  check('our own usage check makes no session; a chat with nothing asked is left out of History', () => {
    for (const cwd of ['C:\\Users\\x\\AppData\\Local\\Temp\\the-observer-limits', '/tmp/the-observer-limits']) hook('probe', 'SessionStart', { source: 'startup', cwd })
    assert.equal(session('probe'), undefined)
    hook('unused', 'SessionStart', { source: 'startup' })
    assert.ok(listed('unused'), 'still open')
    hook('unused', 'SessionEnd', { reason: 'other' })
    assert.ok(!listed('unused'), 'closed with nothing asked')
    hook('used', 'SessionStart', { source: 'startup' })
    hook('used', 'UserPromptSubmit', { prompt: 'hello' })
    hook('used', 'SessionEnd', { reason: 'other' })
    assert.ok(listed('used'))
    saveSettings({ storePrompts: false })
    hook('private', 'SessionStart', { source: 'startup' })
    hook('private', 'UserPromptSubmit', { prompt: 'hello' })
    hook('private', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' }, tool_use_id: 'p1' })
    hook('private', 'SessionEnd', { reason: 'other' })
    saveSettings({ storePrompts: true })
    assert.ok(listed('private'), 'work without stored text')
  })
}

check('the hook data has its own table; an old database is split', () => {
  const raw = id => db.prepare('SELECT payload FROM event_raw WHERE event_id = ?').get(id)?.payload
  hook('raw', 'SessionStart', { source: 'startup' }, Date.now() - 4 * 86_400_000)
  hook('raw', 'UserPromptSubmit', { prompt: 'hello' })
  const [old, now] = db.prepare("SELECT id, payload FROM events WHERE session_id = 'raw' ORDER BY id").all()
  assert.ok(JSON.parse(raw(now.id)).hook_event_name === 'UserPromptSubmit' && raw(old.id))
  assert.equal(now.payload, null)

  const dir = mkdtempSync(join(tmpdir(), 'obs-old-'))
  const file = join(dir, 'observer.db')
  db.prepare('VACUUM INTO ?').run(file)
  const o = new Database(file)
  o.exec("DROP TABLE event_raw; UPDATE events SET payload = '{\"was\":\"here\"}'")
  o.close()
  // Another process: db.ts keeps one connection for good.
  const code = `import { createJiti } from 'jiti'
    const { useDb } = await createJiti(${JSON.stringify(join(root, 'x.mjs'))}, { alias: { '#shared': ${JSON.stringify(join(root, 'shared'))} } }).import(${JSON.stringify(join(root, 'server/utils/db.ts'))})
    const d = useDb(); const n = s => d.prepare(s).get().n
    console.log(JSON.stringify([n('SELECT COUNT(payload) n FROM events'), n('SELECT COUNT(*) n FROM events'), d.prepare('SELECT event_id FROM event_raw').all().map(r => r.event_id)]))`
  const [left, events, kept] = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, encoding: 'utf8', timeout: 20_000, env: { ...process.env, OBSERVER_DATA_DIR: dir } }))
  assert.equal(left, 0)
  assert.equal(events, db.prepare('SELECT COUNT(*) n FROM events').get().n)
  assert.ok(kept.includes(now.id) && !kept.includes(old.id), 'only the last 3 days are kept')
  rmSync(dir, { recursive: true, force: true })
})

check('retention deletes the hook data, not the event', () => {
  trimRawEvents(0)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event_raw').get().n, 0)
  assert.equal(db.prepare("SELECT COUNT(*) n FROM events WHERE session_id = 'raw'").get().n, 2)
})

{
  const { backupDue, backupNow } = await jiti.import(join(root, 'server/utils/backup.ts'))
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m)
  const day = { backupEvery: 'day', backupHour: 12 }
  check('backup: when a copy is due', () => {
    assert.ok(backupDue(0, day, at(26, 9)), 'never made one')
    assert.ok(!backupDue(at(25, 12, 1).getTime(), day, at(26, 11, 59)))
    assert.ok(backupDue(at(25, 12, 1).getTime(), day, at(26, 12)))
    assert.ok(backupDue(at(20, 12, 1).getTime(), day, at(26, 9)), 'the computer was off')
    assert.ok(!backupDue(at(20, 12, 1).getTime(), { ...day, backupEvery: 'week' }, at(26, 13)))
    assert.ok(backupDue(at(20, 12, 1).getTime(), { ...day, backupEvery: 'week' }, at(27, 12)))
    assert.ok(!backupDue(0, { ...day, backupEvery: 'off' }, at(26, 13)))
  })
  const dir = join(dataDir, 'copies')
  mkdirSync(dir)
  const other = 'crewdeck-2020-01-01-120000.db'
  writeFileSync(join(dir, other), 'not made by this Crewdeck')
  saveSettings({ backupFolder: dir, backupKeep: 2 })
  const states = []
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise(r => setTimeout(r, 1010)) // names go by the second
    states.push(await backupNow())
  }
  saveSettings({ backupFolder: join(dir, other) }) // a file, not a folder
  const bad = await backupNow()
  check('backup: the copy opens, only our own old copies are deleted, a failure keeps the last one', () => {
    assert.deepEqual(readdirSync(dir).sort(), [other, ...states.slice(1).map(s => basename(s.file))])
    const copy = new Database(states[2].file)
    assert.equal(copy.prepare('SELECT COUNT(*) n FROM events').get().n, db.prepare('SELECT COUNT(*) n FROM events').get().n)
    copy.close()
    assert.equal(states[2].error, '')
    assert.ok(bad.error && bad.file === states[2].file)
  })
  // Two copies in one second have one name: the second must not count as an older copy and be deleted.
  const quick = join(dataDir, 'quick')
  mkdirSync(quick)
  saveSettings({ backupFolder: quick, backupKeep: 1 })
  await new Promise(r => setTimeout(r, 1010 - Date.now() % 1000)) // the start of a second
  const twice = [await backupNow(), await backupNow()]
  check('backup: two copies in one second leave one', () => {
    assert.equal(twice[0].file, twice[1].file, 'not made in the same second')
    assert.deepEqual(readdirSync(quick), [basename(twice[1].file)])
    assert.equal(twice[1].error, '')
  })
}

// The code panel: saving, and Replace in files
{
  const { readCode, replaceInFile, searchRegExp, writeCode } = await jiti.import(join(root, 'server/utils/code.ts'))
  const file = join(dataDir, 'latin1.txt')
  check('code: a file that is not UTF-8 is shown but never written', () => {
    const bytes = Buffer.from('caf\xe9\nport=1\n', 'latin1')
    writeFileSync(file, bytes)
    const open = readCode(file)
    for (const force of [false, true]) assert.throws(() => writeCode(file, open.content.replace('1', '2'), open.hash, { force }), { statusCode: 415 })
    assert.deepEqual(readFileSync(file), bytes)
    writeFileSync(file, 'café\nport=1\n')
    const good = readCode(file)
    writeCode(file, good.content.replace('1', '2'), good.hash, {})
    assert.equal(readFileSync(file, 'utf8'), 'café\nport=2\n')
  })
  check('code: whole word also works for a term that starts or ends with a symbol', () => {
    const word = q => searchRegExp(q, { regex: false, caseSensitive: true, word: true }, 'g')
    writeFileSync(file, 'total = $price + $prices + price\n')
    assert.equal(replaceInFile(file, word('$price'), '$cost', false), 1)
    assert.equal(replaceInFile(file, word('price'), 'cost', false), 1)
    assert.equal(readFileSync(file, 'utf8'), 'total = $cost + $prices + cost\n')
  })
}

// A file the chat named without its folder (the code panel's /api/code/find)
{
  const { cdFolders, findNamed } = await jiti.import(join(root, 'server/utils/code.ts'))
  const at = (...p) => join(dataDir, ...p)
  for (const d of ['proj/src/deep', 'proj/other', 'away']) mkdirSync(at(d), { recursive: true })
  for (const f of ['proj/top.md', 'proj/src/deep/one.py', 'proj/src/two.py', 'proj/other/two.py', 'away/auto.py']) writeFileSync(at(f), 'x')
  const cwd = at('proj')
  const find = ref => findNamed(cwd, ref)
  const before = await find('auto.py')
  hook('named', 'SessionStart', { cwd, source: 'startup' })
  hook('named', 'PreToolUse', { cwd, tool_name: 'Bash', tool_input: { command: `cd "${at('away')}"; python auto.py` }, tool_use_id: 'n1' })
  const found = { top: await find('top.md'), one: await find('one.py'), deep: await find('deep/one.py'), two: await find('two.py'), auto: await find('auto.py'), none: await find('nope.py'), up: await find('../away/auto.py') }
  check('a file named without its folder: in the project, the only one of that name, or where a command went with cd', () => {
    assert.equal(before, null)
    assert.deepEqual(found, { top: at('proj/top.md'), one: at('proj/src/deep/one.py'), deep: at('proj/src/deep/one.py'), two: null, auto: at('away/auto.py'), none: null, up: at('away/auto.py') })
    assert.deepEqual(cdFolders('cd src && ls; echo cd /no; cd ~/x'), [])
    if (process.platform === 'win32') assert.deepEqual(cdFolders("cd /c/Projects/a; x && cd 'D:\\b c\\'"), ['C:/Projects/a', 'D:/b c'])
  })
}

// Crew themes from folders
{
  const { installCrewTheme, setCrewTheme } = await jiti.import(join(root, 'server/utils/crewThemes.ts'))
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }] }).replace(/.*/, s => s.padEnd(Math.ceil(s.length / 4) * 4)))
  const u32 = (...n) => Buffer.from(new Uint32Array(n).buffer)
  const glb = Buffer.concat([u32(0x46546C67, 2, 28 + json.length + 36, json.length, 0x4E4F534A), json, u32(36, 0x004E4942), Buffer.alloc(36)])
  const make = (path, name) => {
    const dir = join(dataDir, 'themes', path)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'captain.glb'), glb)
    writeFileSync(join(dir, 'theme.json'), JSON.stringify({ format: 1, name, author: 'x', licence: 'MIT', captain: 'captain.glb' }))
    return dir
  }
  const add = async (path, name) => installCrewTheme({ folder: make(path, name) })
  const [first, second, cat, mushroom] = [await add('a/my-theme', 'First'), await add('b/my-theme', 'Second'), await add('猫', 'Cat'), await add('キノコ', 'Mushroom')]
  const again = await add('a/my-theme', 'First, changed')
  // One installed before the path was part of the id keeps its id, so it stays chosen.
  const themes = join(dataDir, 'crew-themes')
  renameSync(join(themes, second.id), join(themes, 'folder--my-theme'))
  setCrewTheme({ captain: 'folder--my-theme' })
  const old = await add('b/my-theme', 'Second, changed')
  check('Crew themes: folders of the same name are kept apart, the same folder again replaces itself', () => {
    assert.equal(new Set([first, second, cat, mushroom].map(r => r.id)).size, 4)
    assert.equal(again.id, first.id)
    assert.equal(old.id, 'folder--my-theme')
    assert.equal(old.themes.current.captain, 'folder--my-theme')
    assert.deepEqual(old.themes.installed.map(t => t.name).sort(), ['Cat', 'First, changed', 'Mushroom', 'Second, changed'])
  })
}

check('Instructions for new chats: line ends, no NUL, a limit, text only', () => {
  const kept = v => saveSettings({ newChatInstructions: v }).newChatInstructions
  assert.equal(kept(' Say "hi"\r\nin 100%\0 '), 'Say "hi"\nin 100%')
  assert.equal(kept('x'.repeat(9000)).length, 4000)
  assert.equal(kept({ a: 1 }), '')
})

{
  const { projectIdFor } = globalThis
  check('project id: folder case ignored on Windows and macOS, kept on Linux (two folders there)', () => {
    if (process.platform === 'linux') assert.notEqual(projectIdFor('/home/a/App'), projectIdFor('/home/a/app'))
    else assert.equal(projectIdFor('C:/Work/App'), projectIdFor('c:/work/app'))
  })
  const { previewUrl, previewFile } = globalThis
  check('previews: on Linux two folders that differ only in case get their own token, and one never reaches the other', () => {
    const token = u => u.split('/')[2]
    const base = mkdtempSync(join(tmpdir(), 'obs-case-'))
    const [upper, lower] = [join(base, 'App'), join(base, 'app')]
    if (process.platform === 'linux') {
      for (const d of [upper, lower]) { mkdirSync(d); writeFileSync(join(d, 'a.html'), d) }
      const [a, b] = [token(previewUrl(join(upper, 'a.html'))), token(previewUrl(join(lower, 'a.html')))]
      assert.notEqual(a, b)
      assert.equal(previewFile(b, 'a.html'), join(lower, 'a.html'))
      assert.equal(previewFile(a, '../app/a.html'), null, 'outside its folder')
    } else assert.equal(token(previewUrl(join(upper, 'a.html'))), token(previewUrl(join(base, 'APP', 'a.html'))))
    rmSync(base, { recursive: true, force: true })
  })
}

{
  const { quietNow, APPROVAL_HOLDS_MS } = globalThis
  check('automatic update: a working session holds it back, an approval only while recent', () => {
    const before = db.prepare('SELECT id, status FROM sessions').all()
    try {
      db.prepare("UPDATE sessions SET status = 'idle'").run()
      const now = Date.now()
      const id = before[0].id
      assert.equal(quietNow(now), true)
      db.prepare("UPDATE sessions SET status = 'needs_approval', last_event_at = ? WHERE id = ?").run(now, id)
      assert.equal(quietNow(now), false, 'an approval just asked')
      assert.equal(quietNow(now + APPROVAL_HOLDS_MS + 1), true, 'one left behind (session closed while it waited)')
      db.prepare("UPDATE sessions SET status = 'thinking' WHERE id = ?").run(id)
      assert.equal(quietNow(now + APPROVAL_HOLDS_MS + 1), false, 'working: its own timers end it')
    } finally {
      const put = db.prepare('UPDATE sessions SET status = ? WHERE id = ?')
      for (const r of before) put.run(r.status, r.id)
    }
  })
}

db.close()
rmSync(dataDir, { recursive: true, force: true })
if (failed) { console.log(`reducer: ${failed} failed`); process.exit(1) }
console.log('reducer: ok')
