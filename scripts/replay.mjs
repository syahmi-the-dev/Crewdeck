#!/usr/bin/env node
// Sends a realistic set of simulated Claude Code hook events to Crewdeck.
// For testing only:  OBSERVER_URL=http://127.0.0.1:3000 OBSERVER_TOKEN=... node scripts/replay.mjs [--check]
import { mkdirSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

const BASE = process.env.OBSERVER_URL || 'http://127.0.0.1:3000'
const TOKEN = process.env.OBSERVER_TOKEN || ''
// Laid out like ~/.claude/projects; the server on this machine reads the transcripts at these paths directly.
const DIR = join(tmpdir(), 'observer-sim', 'projects')
mkdirSync(DIR, { recursive: true })

let clock = Date.now() - 45 * 60_000
const tick = (s = 5) => (clock += s * 1000)
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function send(payload, source = 'Antigravity') {
  payload._observer = { ts: clock, runtime: 'claude-code', source, v: 1 }
  const res = await fetch(`${BASE}/api/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-observer-token': TOKEN },
    body: JSON.stringify(payload)
  })
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
}

function usage(path, model, input, output, cacheRead, cacheWrite, extra = {}) {
  appendFileSync(path, `${JSON.stringify({
    type: 'assistant', timestamp: new Date(clock).toISOString(), ...extra,
    message: { id: `msg_${randomUUID().slice(0, 12)}`, model, usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: cacheWrite } }
  })}\n`)
}

function session(cwd, model = 'claude-opus-5-5') {
  const id = randomUUID()
  const transcript = join(DIR, `${id}.jsonl`)
  const base = { session_id: id, transcript_path: transcript, cwd, permission_mode: 'default' }
  let n = 0
  const s = {
    id, transcript,
    ev: (name, extra = {}) => send({ ...base, hook_event_name: name, ...extra }),
    start: async () => { tick(1); await s.ev('SessionStart', { source: 'startup', model }) },
    prompt: async (prompt) => { tick(8); await s.ev('UserPromptSubmit', { prompt }) },
    tool: async (tool_name, tool_input, { fail, keepOpen, agent } = {}) => {
      const tool_use_id = `toolu_${id.slice(0, 6)}_${n++}`
      const a = agent ? { agent_id: agent.id, agent_type: agent.type } : {}
      tick(3)
      await s.ev('PreToolUse', { tool_name, tool_input, tool_use_id, ...a })
      if (keepOpen) return tool_use_id
      tick(4)
      if (fail) await s.ev('PostToolUseFailure', { tool_name, tool_input, tool_use_id, error: fail, duration_ms: 3800, ...a })
      else await s.ev('PostToolUse', { tool_name, tool_input, tool_use_id, tool_response: { ok: true }, duration_ms: 1200, ...a })
      usage(agent ? join(DIR, id, 'subagents', `agent-${agent.id}.jsonl`) : transcript, model, 6, 420, 24000, 1800)
      return tool_use_id
    },
    todos: async (todos) => s.tool('TodoWrite', { todos }),
    spawn: async (type, description) => {
      const tool_use_id = `toolu_${id.slice(0, 6)}_${n++}`
      tick(3)
      await s.ev('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: type, description, prompt: description }, tool_use_id })
      const agent = { id: `a${randomUUID().slice(0, 15)}`, type, tool_use_id }
      mkdirSync(join(DIR, id, 'subagents'), { recursive: true })
      tick(1)
      await s.ev('SubagentStart', { agent_id: agent.id, agent_type: type })
      return agent
    },
    finishAgent: async (agent, message) => {
      tick(6)
      usage(join(DIR, id, 'subagents', `agent-${agent.id}.jsonl`), 'claude-sonnet-5-5', 10, 1600, 52000, 6000)
      await s.ev('SubagentStop', { agent_id: agent.id, agent_type: agent.type, last_assistant_message: message, agent_transcript_path: join(DIR, id, 'subagents', `agent-${agent.id}.jsonl`) })
      tick(1)
      await s.ev('PostToolUse', { tool_name: 'Agent', tool_input: { subagent_type: agent.type }, tool_use_id: agent.tool_use_id, tool_response: { ok: true } })
    },
    stop: async (msg = 'Done.') => {
      usage(transcript, model, 12, 900, 31000, 2400)
      tick(5)
      await s.ev('Stop', { last_assistant_message: msg, stop_hook_active: false })
    }
  }
  return s
}

const P = {
  bookshop: 'C:\\Projects\\bookshop',
  invoicer: 'C:\\Projects\\invoicer',
  fieldnotes: 'C:\\Projects\\fieldnotes',
  notes: 'C:\\Projects\\notes'
}

// Ended earlier today
const f = session(P.notes, 'claude-sonnet-5-5')
await f.start()
await f.prompt('Write the release notes for version 2.0')
await f.tool('Read', { file_path: 'C:\\Projects\\notes\\CHANGELOG.md' })
await f.tool('Edit', { file_path: 'C:\\Projects\\notes\\CHANGELOG.md', old_string: 'a', new_string: 'b' })
await f.ev('PostToolUse', { tool_name: 'Edit', tool_use_id: 'toolu_f_leak', tool_input: { file_path: 'C:\\Projects\\notes\\CHANGELOG.md', old_string: 'a', new_string: 'b' },
  tool_response: { filePath: 'C:\\Projects\\notes\\CHANGELOG.md', oldString: 'FILE-BODY-OLD', newString: 'FILE-BODY-NEW', originalFile: 'FILE-BODY-ORIGINAL', structuredPatch: [{ lines: ['-FILE-BODY-HUNK', '+x'] }] } })
await f.stop('Release notes written.')
tick(60)
await f.ev('SessionEnd', { reason: 'prompt_input_exit' })

// A: bookshop — running a long test after a subagent
const a = session(P.bookshop)
await a.start()
await a.prompt('Add a wish list to the bookshop and cover it with tests. API_KEY=sk-ant-EXAMPLE-not-a-real-key-0000')
await a.todos([
  { content: 'Find where the book pages are built', activeForm: 'Finding the book pages', status: 'completed' },
  { content: 'Add the wish list button', activeForm: 'Adding the wish list button', status: 'completed' },
  { content: 'Write tests for the wish list', activeForm: 'Writing wish list tests', status: 'in_progress' },
  { content: 'Update the help page', activeForm: 'Updating the help page', status: 'pending' }
])
const ex = await a.spawn('Explore', 'Map the book pages')
await a.tool('Grep', { pattern: 'bookPage\\(', path: 'src' }, { agent: ex })
await a.tool('Read', { file_path: 'C:\\Projects\\bookshop\\src\\server.ts' }, { agent: ex })
await a.finishAgent(ex, 'Book pages are built in src/server.ts by bookPage().')
await a.tool('Write', { file_path: 'C:\\Projects\\bookshop\\src\\wishList.ts', content: 'export const x = 1\n' })
await a.tool('Edit', { file_path: 'C:\\Projects\\bookshop\\src\\server.ts', old_string: 'x', new_string: 'y' })
await a.tool('Bash', { command: 'npm test -- wishList', description: 'Run wish list tests' }, { fail: 'Exit code 1\n2 failing' })
await a.tool('Edit', { file_path: 'C:\\Projects\\bookshop\\test\\wishList.test.ts', old_string: 'x', new_string: 'y' })

// B: invoicer — needs approval
const b = session(P.invoicer)
await b.start()
await b.prompt('Publish the gift card branch')
await b.tool('Bash', { command: 'git fetch origin && git rebase origin/main' })
tick(2)
const pushInput = { command: 'git push --force-with-lease origin feature/gift-cards', description: 'Force-push rebased branch' }
await b.ev('PreToolUse', { tool_name: 'Bash', tool_input: pushInput, tool_use_id: 'toolu_push' })
tick(1)
await b.ev('PermissionRequest', { tool_name: 'Bash', tool_input: pushInput })

// C: fieldnotes — your turn
const c = session(P.fieldnotes, 'claude-sonnet-5-5')
await c.start()
await c.prompt('Why are some bird sightings missing from search?')
await c.tool('Glob', { pattern: 'src/**/*.ts' })
await c.tool('Read', { file_path: 'C:\\Projects\\fieldnotes\\src\\search\\birds.ts' })
await c.tool('Grep', { pattern: 'toLowerCase', path: 'src/search' })
// A foreground subagent that fires no SubagentStart/SubagentStop (web-fetch ends through a handback).
await c.ev('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'web-fetch', description: 'Read search docs' }, tool_use_id: 'toolu_c_wf' })
const wf = { id: `a${randomUUID().slice(0, 15)}`, type: 'web-fetch' }
mkdirSync(join(DIR, c.id, 'subagents'), { recursive: true })
await c.tool('WebFetch', { url: 'https://nodejs.org/api/util.html' }, { agent: wf })
tick(2)
await c.ev('PostToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'web-fetch', description: 'Read search docs' }, tool_use_id: 'toolu_c_wf', tool_response: { status: 'completed', agentId: wf.id } })
appendFileSync(c.transcript, `${JSON.stringify({ type: 'ai-title', aiTitle: 'Bird sightings missing from search', sessionId: c.id })}\n`)
await c.stop('Search skips bird names written in capitals (birds.ts); I can fix it if you want.')

// D: bookshop second session — failed on API error
const d = session(P.bookshop)
await d.start()
await d.prompt('Draw a map of the bookshop shelves')
await d.tool('Read', { file_path: 'C:\\Projects\\bookshop\\src\\shelves.ts' })
tick(4)
await d.ev('UserPromptSubmit', { prompt: '<task-notification>\n<task-id>a0d3</task-id>\n<status>completed</status>\n<summary>Agent "Map builder" finished</summary>\n</task-notification>' })
tick(10)
await d.ev('StopFailure', { error: 'rate_limit', error_details: '429 Too Many Requests', last_assistant_message: 'API Error: Rate limit reached' })

// E: invoicer — waiting on a Plan subagent, plus a parallel Explore
const e = session(P.invoicer)
await e.start()
await e.prompt('Plan monthly reminders for unpaid invoices')
const plan = await e.spawn('Plan', 'Design the reminder plan')
await e.tool('Read', { file_path: 'C:\\Projects\\invoicer\\src\\reminders.ts' }, { agent: plan })
await e.tool('WebSearch', { query: 'run a task once a month in node' }, { agent: plan })
usage(join(DIR, e.id, 'subagents', `agent-${plan.id}.jsonl`), 'claude-opus-5-5', 20, 2100, 88000, 9000)
// A subagent the main agent stops with TaskStop, mid tool call: no PostToolUse and no SubagentStop follow.
const halted = await e.spawn('general-purpose', 'Check the e-mail queue')
await e.tool('Bash', { command: 'npm run queue:check' }, { agent: halted, keepOpen: true })
await e.tool('TaskStop', { task_id: halted.id })

// A continues: long test run left open
clock = Date.now() - 40_000
await a.tool('Bash', { command: 'npm test', description: 'Run the full test suite' }, { keepOpen: true })

// E: the Plan agent is still working right now
clock = Date.now() - 5_000
await e.tool('Grep', { pattern: 'sendReminders', path: 'src' }, { agent: plan, keepOpen: true })

// G and H: background subagents outlive the turn. G's is still running; H's finished after the turn.
async function backgroundRun(s, finish) {
  await s.start()
  await s.prompt('Count the butterfly notes in the background')
  const tool_use_id = `toolu_${s.id.slice(0, 6)}_bg`
  await s.ev('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'Explore', description: 'Count butterfly notes', run_in_background: true }, tool_use_id })
  tick(1)
  const agent = { id: `a${randomUUID().slice(0, 15)}`, type: 'Explore' }
  await s.ev('SubagentStart', { agent_id: agent.id, agent_type: 'Explore' })
  await s.ev('PostToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'Explore' }, tool_use_id, tool_response: { status: 'async_launched' } })
  await s.stop('Started counting in the background; I will report when it finishes.')
  if (finish) {
    tick(3)
    await s.ev('SubagentStop', { agent_id: agent.id, agent_type: 'Explore', last_assistant_message: 'Counted 42 butterfly notes.' })
  }
}
clock = Date.now() - 30_000
const g = session(P.fieldnotes, 'claude-sonnet-5-5')
await backgroundRun(g, false)
const h = session(P.fieldnotes, 'claude-sonnet-5-5')
await backgroundRun(h, true)

// K: a Claude Code prompt with a block the IDE adds in front of what the user typed.
const k = session(P.invoicer)
await k.start()
await k.prompt('<browser_instruction># Claude in Chrome browser automation\nUse the tools.</browser_instruction>\nAdd a thank-you line to invoices')

console.log('Simulated 9 sessions across 4 projects.')

// --check: assert the server left each simulated session in the expected state.
if (process.argv.includes('--check')) {
  const view = async s => (await (await fetch(`${BASE}/api/sessions?q=${s.id}`)).json()).items[0]
  // c is "your turn" 40 minutes ago, so the idle timer may already have moved it.
  const expected = [[f, ['ended']], [a, ['running_tool']], [b, ['needs_approval']], [c, ['your_turn', 'idle']], [d, ['failed']], [e, ['waiting_subagent']], [g, ['waiting_subagent']], [h, ['your_turn']]]
  for (const [s, ok] of expected) {
    const v = await view(s)
    assert(ok.includes(v?.status), `session in ${v?.projectName}: status ${v?.status}, expected ${ok.join(' or ')}`)
    assert.notEqual(v.projectId, 'unknown')
  }
  const av = await view(a)
  assert.deepEqual(av.taskProgress, { done: 2, total: 4 })
  assert((await view(c)).tokens.output > 0, 'no token usage read from the transcript (is it mounted?)')
  assert(!av.lastPrompt.includes('not-a-real-key'), 'API key in the prompt was not masked')
  assert.equal(av.agents.find(x => x.type === 'Explore')?.status, 'completed')
  assert.equal((await view(e)).agents.find(x => x.type === 'Plan')?.status, 'working')
  const halt = (await view(e)).agents.find(x => x.type === 'general-purpose')
  assert.equal(halt?.status, 'stopped', 'subagent stopped with TaskStop still working')
  assert.equal(halt?.currentTool, null, 'stopped subagent kept its open tool call')
  assert.equal((await view(d)).lastPrompt, 'Draw a map of the bookshop shelves', 'automated prompt replaced the user prompt')
  assert.equal((await view(g)).statusDetail, '1 background subagent working')
  assert.equal((await view(c)).title, 'Bird sightings missing from search', 'transcript ai-title not picked up')
  const cwf = (await view(c)).agents.find(x => x.type === 'web-fetch')
  assert.equal(cwf?.status, 'completed', 'foreground subagent without SubagentStop still working')
  assert.equal(cwf?.description, 'Read search docs')
  const { timeline: fEvents } = await (await fetch(`${BASE}/api/sessions/${f.id}`)).json()
  const fDetail = (await Promise.all(fEvents.map(e => fetch(`${BASE}/api/events/${e.id}`).then(r => r.text())))).join()
  assert(fDetail.includes('toolu_f_leak') && !fDetail.includes('FILE-BODY'), 'file contents from a tool result were stored')
  const live = await (await fetch(`${BASE}/api/live`)).json()
  assert(live.events.some(x => x.sessionId === d.id && x.summary === 'Background task completed: Agent "Map builder" finished'), 'automated prompt not summarised in the feed')
  const projects = await (await fetch(`${BASE}/api/projects`)).json()
  assert(!projects.some(p => p.id === 'unknown'), 'phantom "Unknown project" row exists')
  assert.equal((await view(k)).lastPrompt, 'Add a thank-you line to invoices', 'IDE-injected block kept in the prompt')
  // A tool probing Claude Code from the temp folder stays off the live views, but History keeps it.
  const probe = session('C:\\Users\\me\\AppData\\Local\\Temp\\claude-limits-Ab12cd', 'claude-haiku-5-5')
  await probe.start()
  await probe.prompt('Reply')
  tick(2)
  await probe.ev('Stop', { last_assistant_message: 'What would you like to do?' })
  const live2 = await (await fetch(`${BASE}/api/live`)).json()
  assert(!live2.sessions.some(x => x.id === probe.id), 'temp-folder probe shown on the live board')
  assert(!live2.events.some(x => x.sessionId === probe.id), 'temp-folder probe shown in Live activity')
  assert(!(await (await fetch(`${BASE}/api/projects`)).json()).some(p => p.id.includes('claude-limits')), 'temp-folder probe listed as a project')
  assert.equal((await view(probe))?.id, probe.id, 'temp-folder probe missing from History')
  // Pause from the dashboard: with a gated hook v11+ each agent is handed the instruction once, with a tool call.
  const p = session(P.invoicer)
  await p.start()
  await p.prompt('Sort the invoices by colour')
  const gated = async (extra = {}) => (await fetch(`${BASE}/api/events`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-observer-token': TOKEN },
    body: JSON.stringify({ session_id: p.id, cwd: P.invoicer, hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'sort.ts' }, tool_use_id: `toolu_p_${randomUUID()}`, ...extra, _observer: { ts: tick(1), runtime: 'claude-code', source: 'Antigravity', v: 11, gate: true } })
  })).json()
  const pause = (origin) => fetch(`${BASE}/api/sessions/${p.id}/pause`, { method: 'POST', headers: origin ? { origin } : {} })
  assert(!(await gated()).pause, 'pause instruction handed over without a Pause')
  assert.equal((await view(p)).pause, 'available')
  assert(!(await pause('https://evil.example')).ok, 'Pause accepted from another origin')
  assert((await pause(BASE)).ok, 'Pause refused from the dashboard')
  assert.equal((await view(p)).pause, 'requested')
  assert.match((await gated()).pause ?? '', /end your turn/, 'main agent not told to pause')
  assert.equal((await view(p)).pause, 'told')
  assert((await (await fetch(`${BASE}/api/sessions/${p.id}`)).text()).includes('Pause the work'), 'pause not shown in the conversation')
  assert(!(await gated()).pause, 'main agent told to pause twice')
  assert.match((await gated({ agent_id: 'apause0000000001', agent_type: 'Explore' })).pause ?? '', /return now/, 'subagent not told to pause')
  await p.ev('SubagentStop', { agent_id: 'apause0000000001', agent_type: 'Explore' })
  await p.stop('Paused. Done: nothing yet.')
  const pv = await view(p)
  assert.equal(pv.statusDetail, 'Paused from Crewdeck', `paused session reads "${pv.statusDetail}"`)
  assert.equal(pv.pause, 'available', 'pause request outlived the turn')

  console.log('Check passed.')
}
