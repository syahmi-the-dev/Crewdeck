// End-to-end check of New Chat against real Claude Code (Haiku, a few short turns, so it costs a little).
// Starts the built server on a throwaway port with its own data folder, and gives the chats it starts an extra hook
// entry (this repo's hooks/hook.mjs, reporting to that port), so the installed hook and a running dashboard on 4317
// are left alone. Needs `npx nuxt build` first.
//   node scripts/desk.test.mjs
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// The installed hook reports only to a server that has its token (ADR 0034).
const hookToken = JSON.parse(readFileSync(join(homedir(), '.the-observer', 'config.json'), 'utf8')).token ?? ''
const PORT = 4319
const base = `http://127.0.0.1:${PORT}`
const work = mkdtempSync(join(tmpdir(), 'observer-desk-'))
const project = join(work, 'project')
spawnSync(process.platform === 'win32' ? 'cmd' : 'sh', process.platform === 'win32' ? ['/c', 'mkdir', project] : ['-c', `mkdir -p "${project}"`])

// The installed hook entries, pointed at this repo's hook (which honours OBSERVER_URL).
const user = JSON.parse(readFileSync(join(homedir(), '.claude', 'settings.json'), 'utf8'))
const hook = join(root, 'hooks', 'hook.mjs').replace(/\\/g, '/')
const hooks = {}
for (const [ev, groups] of Object.entries(user.hooks ?? {})) {
  const ours = groups.flatMap(g => (g.hooks ?? []).filter(h => /the-observer[\\/]hook\.mjs/.test(h.command ?? '')).map(h => ({ matcher: g.matcher, hooks: [{ ...h, command: h.command.replace(/"[^"]*the-observer[\\/]hook\.mjs"/, `"${hook}"`) }] })))
  if (ours.length) hooks[ev] = ours
}
assert.ok(hooks.SessionStart && hooks.PreToolUse, 'the hook is installed (node hooks/install.mjs)')
// An installed hook from this repo (v12+) already follows OBSERVER_URL; an older one needs this repo's copy beside it.
const installed = readFileSync(join(homedir(), '.the-observer', 'hook.mjs'), 'utf8')
const settingsFile = join(work, 'settings.json')
if (!installed.includes('OBSERVER_URL')) writeFileSync(settingsFile, JSON.stringify({ hooks }))

// OBSERVER_TEST_SERVER: a build elsewhere (the running dashboard locks .output while it runs).
const server = spawn(process.execPath, [process.env.OBSERVER_TEST_SERVER || join(root, '.output', 'server', 'index.mjs')], {
  cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(PORT), OBSERVER_DATA_DIR: join(work, 'data'), OBSERVER_SPOOL_DIR: join(work, 'spool'), OBSERVER_TOKEN: hookToken, OBSERVER_URL: `${base}/api/events`, OBSERVER_DESK_SETTINGS: settingsFile },
})
let log = ''
server.stdout.on('data', d => { log += d })
server.stderr.on('data', d => { log += d })
const stop = () => { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' }); else server.kill() }

const H = { 'content-type': 'application/json', origin: base }
const post = async (p, body) => {
  const r = await fetch(base + p, { method: 'POST', headers: H, body: JSON.stringify(body ?? {}) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${p} ${r.status} ${j.statusMessage ?? j.message ?? ''}`)
  return j
}
const detail = id => fetch(`${base}/api/sessions/${id}`).then(r => r.json())
// Approving needs the hash of the whole request, as the card reads it.
const approve = async id => post(`/api/approvals/${id}/decide`, { behavior: 'allow', seen: (await (await fetch(`${base}/api/approvals/${id}/input`)).json()).hash })
const wait = async (fn, ms, what) => {
  for (const t = Date.now(); Date.now() - t < ms; await new Promise(r => setTimeout(r, 1000))) { const v = await fn(); if (v) return v }
  throw new Error(`timeout: ${what}`)
}

// The next-step card, without naming the tool: Claude needs something only the user can do.
async function cardCheck() {
  const { id } = await post('/api/desk/start', { cwd: project, model: 'haiku', effort: 'low', mode: 'default', prompt: 'We will add a small C# app here later. It needs the .NET 10 SDK, which only I can install, by hand. Do not check or run anything. Tell me in one sentence to install it and end your turn; I continue when it is there.' })
  const x = await wait(async () => { const y = await detail(id); return y.session?.status === 'your_turn' && y.messages.some(m => m.role === 'assistant') && y }, 90000, 'card check')
  const card = x.chat.find(c => c.kind === 'tool' && c.name === 'mcp__observer__next_step')
  assert.ok(card, `Claude shows the next-step card: ${JSON.stringify(x.chat.map(c => c.name ?? c.kind))}`)
  assert.equal(card.result?.error, false, 'it needs no approval')
  assert.ok(card.input.ask && card.input.actions.every(a => a.label), 'a question and buttons')
  console.log('next-step card ok:', card.input.ask, card.input.actions.map(a => a.label))
}

// A message sent while the main agent waits on a foreground subagent is answered at once; the subagent goes on in the
// background, can still ask for approval, and its report arrives. `early`: sent before the subagent has started.
async function queuedCheck(early) {
  const file = join(project, early ? 'early.txt' : 'late.txt')
  const { id } = await post('/api/desk/start', { cwd: project, model: 'haiku', effort: 'low', mode: 'default', prompt: `Call the Agent tool exactly once (general-purpose, run_in_background: false) with this prompt: "Run the shell command: sleep 20 . Then use the Write tool to create ${file.replace(/\\/g, '/')} containing ok. Then reply AGENT-DONE." When it has returned, tell me what it replied.` })
  const allow = async () => { const a = (await detail(id)).session.openApproval; if (a) await approve(a.id) }
  if (!early) await wait(async () => { await allow(); return (await detail(id)).session.status === 'waiting_subagent' }, 60000, 'waiting on the subagent')
  await post(`/api/desk/${id}/send`, { text: 'Meanwhile: what is 6 times 7? Answer with the number.' })
  const t0 = Date.now()
  await wait(async () => { await allow(); const x = await detail(id); return x.chat.some(c => c.kind === 'assistant' && /42/.test(c.text)) }, 90000, 'answer to the queued message')
  assert.ok(!existsSync(file), 'answered while the subagent still works')
  console.log(`queued message (${early ? 'early' : 'late'}) answered after`, Date.now() - t0, 'ms')
  await wait(async () => { await allow(); return existsSync(file) }, 60000, 'the subagent finished its work')
  await wait(async () => { await allow(); const x = await detail(id); return x.session.status === 'your_turn' && x.chat.some(c => c.kind === 'assistant' && /AGENT-DONE/.test(c.text)) }, 60000, 'the subagent reported back')
  console.log(`queued message (${early ? 'early' : 'late'}): the subagent finished and reported`)
}

// Send now on a message that waits behind a shell command: read at once, and the command goes on in the background.
async function sendNowCheck() {
  const { id } = await post('/api/desk/start', { cwd: project, model: 'haiku', effort: 'low', mode: 'default', prompt: 'Use your shell tool (Bash or PowerShell) to run exactly, in the foreground: sleep 45 . Then say done.' })
  const allow = async () => { const a = (await detail(id)).session.openApproval; if (a) await approve(a.id) }
  await wait(async () => { await allow(); return /^(Bash|PowerShell)$/.test((await detail(id)).session.openTool ?? '') }, 60000, 'shell running')
  const now = () => fetch(`${base}/api/desk/${id}/send-now`, { method: 'POST', headers: H })
  assert.equal((await now()).status, 409, 'nothing waits')
  await post(`/api/desk/${id}/send`, { text: 'Meanwhile: what is 6 times 7? Answer with the number.' })
  await wait(async () => (await detail(id)).session.desk.queued.some(m => m.waits), 10000, 'it waits')
  const t0 = Date.now()
  assert.equal((await now()).status, 200)
  const x = await wait(async () => { await allow(); const y = await detail(id); return y.chat.some(c => c.kind === 'assistant' && /42/.test(c.text)) && y }, 25000, 'answered while the command runs')
  assert.ok(x.session.backgroundTasks.some(t => t.kind === 'shell'), 'the command goes on')
  assert.equal(x.session.desk.queued.length, 0)
  console.log('send now ok after', Date.now() - t0, 'ms')
  await post(`/api/desk/${id}/close`)
}

// Edit and Delete on a waiting message: Claude never gets it, the one sent after it still arrives, and the text and
// files come back as typed. One Claude has read can't be taken back.
async function takeBackCheck() {
  const del = (id, key) => fetch(`${base}/api/desk/${id}/queued?key=${key}`, { method: 'DELETE', headers: H })
  const { ref } = await (await fetch(`${base}/api/attachments`, { method: 'POST', headers: { origin: base, 'x-file-name': 'note.txt', 'content-type': 'text/plain' }, body: 'hi' })).json()
  const { id } = await post('/api/desk/start', { cwd: project, model: 'haiku', effort: 'low', mode: 'default', prompt: 'Use your shell tool (Bash or PowerShell) to run exactly, in the foreground: sleep 15 . Then say done.' })
  const allow = async () => { const a = (await detail(id)).session.openApproval; if (a) await approve(a.id) }
  await wait(async () => { await allow(); return (await detail(id)).session.status === 'running_tool' }, 60000, 'shell running')
  const long = `Say BANANA. ${'x'.repeat(5000)}` // longer than the panel's copy of it
  await post(`/api/desk/${id}/send`, { text: long, attachments: [ref] })
  await post(`/api/desk/${id}/send`, { text: 'Say KIWI.' })
  const q = await wait(async () => { const x = (await detail(id)).session.desk.queued; return x.length === 2 && x.every(m => m.waits) && x }, 10000, 'both wait')
  const r = await del(id, q[0].key)
  assert.equal(r.status, 200)
  const was = await r.json()
  assert.equal(was.text, long)
  assert.deepEqual(was.attachments.map(a => a.ref), [ref])
  assert.deepEqual((await detail(id)).session.desk.queued.map(m => m.text), ['Say KIWI.'])
  assert.equal((await del(id, q[0].key)).status, 409, 'only once')
  await wait(async () => { await allow(); const x = await detail(id); return x.session.status === 'your_turn' && x.chat.some(c => c.kind === 'assistant' && /KIWI/i.test(c.text)) }, 90000, 'the other message is answered')
  assert.ok(!(await detail(id)).chat.some(c => /BANANA/i.test(c.text ?? '')), 'Claude never got the first one')
  assert.equal((await del(id, q[1].key)).status, 409, 'read already')
  console.log('waiting message taken back ok')
}

// Fork, on a chat of its own beside the others: a new chat that knows turn 1 but not turn 2; the first one keeps running.
async function forkCheck() {
  const idle = (id, n) => wait(async () => { const x = await detail(id); return x.session?.status === 'your_turn' && x.messages.filter(m => m.role === 'assistant').length >= n && x }, 90000, `fork check, reply ${n}`)
  const { id } = await post('/api/desk/start', { cwd: project, model: 'haiku', effort: 'low', mode: 'default', prompt: 'The first word is plum. Reply with only: ok' })
  const at = (await idle(id, 1)).chat.findLast(c => c.kind === 'assistant').key.split(':')[0]
  await post(`/api/desk/${id}/send`, { text: 'The second word is kiwi. Reply with only: ok' })
  await idle(id, 2)
  await assert.rejects(post(`/api/desk/${id}/fork`, { at: '00000000-0000-4000-8000-000000000000' }), /404/, 'an unknown reply is refused')
  const { id: forked } = await post(`/api/desk/${id}/fork`, { at })
  assert.notEqual(forked, id)
  await post(`/api/desk/${forked}/send`, { text: 'List every word I have given you so far, nothing else.' })
  const f = await idle(forked, 1)
  const answer = f.messages.filter(m => m.role === 'assistant').at(-1).text
  assert.ok(/plum/i.test(answer) && !/kiwi/i.test(answer), `the fork ends at the chosen reply: ${answer}`)
  assert.ok(f.messages.some(m => /plum/.test(m.text)) && !f.messages.some(m => /kiwi/.test(m.text)), 'only the kept messages came along')
  assert.equal((await detail(id)).session.desk?.alive, true, 'the first chat still runs')
  // Rewind to before the second message: a new chat too, and the old one ends.
  const kiwi = (await detail(id)).messages.find(m => m.role === 'user' && /kiwi/.test(m.text))
  const { id: back } = await post(`/api/desk/${id}/rewind`, { ts: kiwi.ts, conversation: true })
  const b = await detail(back)
  assert.ok(back !== id && b.messages.some(m => /plum/.test(m.text)) && !b.messages.some(m => /kiwi/.test(m.text)), 'rewind keeps what came before that message')
  assert.equal((await detail(id)).session.desk?.movedTo, back, 'the panel follows the rewound chat')
  await Promise.all([forked, back].map(x => post(`/api/desk/${x}/close`)))
  console.log('fork and rewind ok:', answer.slice(0, 60))
}

try {
  await wait(async () => (await fetch(`${base}/api/health`).catch(() => null))?.ok, 30000, 'server up')
  assert.equal((await fetch(`${base}/api/desk/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403, 'origin check')
  const forkFailed = forkCheck().then(() => null, e => e)
  const cardFailed = cardCheck().then(() => null, e => e)
  const lateFailed = queuedCheck(false).then(() => null, e => e)
  const earlyFailed = queuedCheck(true).then(() => null, e => e)
  const takeBackFailed = takeBackCheck().then(() => null, e => e)
  const sendNowFailed = sendNowCheck().then(() => null, e => e)

  const { id } = await post('/api/desk/start', { cwd: project, model: 'haiku', effort: 'low', mode: 'default', prompt: 'Use the Write tool to create desk.txt in the current folder containing the word desk. Then reply with one word.' })
  let d = await detail(id)
  assert.equal(d.session.source, 'Desk')
  assert.equal(d.session.desk?.alive, true)
  console.log('started', id)

  const appr = await wait(async () => (await detail(id)).session.openApproval, 120000, 'approval')
  console.log('approval:', appr.toolName ?? appr.tool, appr.summary ?? '')
  d = await detail(id)
  assert.equal(d.approvals.filter(a => !a.resolved_at).length, 1, 'one open approval (no duplicate from the hook)')
  await approve(appr.id)
  await wait(async () => existsSync(join(project, 'desk.txt')), 60000, 'file written')
  d = await wait(async () => { const x = await detail(id); return x.session.status === 'your_turn' && x.messages.filter(m => m.role === 'assistant').length >= 1 && x }, 90000, 'turn 1 done')
  assert.ok(d.messages.some(m => m.role === 'user' && /desk\.txt/.test(m.text)), 'the first prompt is in the conversation (UserPromptSubmit fired)')
  console.log('turn 1 ok; model', d.session.model)
  // The conversation like Claude Code shows it: the Write call with its result, then Claude's text (from the transcript).
  const write = d.chat.find(c => c.kind === 'tool' && c.name === 'Write')
  assert.ok(write?.result && !write.result.error, 'the Write call and its result are in the chat')
  assert.ok(!JSON.stringify(write.input).includes('desk"'), 'file contents stay out of the chat (size only)')
  assert.ok(d.chat.findIndex(c => c.kind === 'assistant') > d.chat.indexOf(write), "Claude's reply comes after the tool call")
  // Claude Code's own context count (get_context_usage after the turn), for the panel's gauge.
  const ctx = await wait(async () => { const c = (await detail(id)).session.context; return c?.exact && c }, 30000, "context count")
  assert.ok(ctx.used > 1000 && ctx.max >= ctx.used && (ctx.compactAt === null || ctx.compactAt < ctx.max), `context ${JSON.stringify(ctx)}`)
  console.log('context', ctx.used, 'of', ctx.max, 'compact at', ctx.compactAt)
  // /btw: a side question answered from the chat's context, kept out of the conversation.
  await post(`/api/desk/${id}/btw`, { question: 'What is the name of the file you just created?' })
  const btw = await wait(async () => { const b = (await detail(id)).session.desk?.btw?.[0]; return (b?.response || b?.error) && b }, 60000, 'btw answer')
  assert.ok(/desk\.txt/i.test(btw.response ?? ''), `btw answer names the file: ${btw.response ?? btw.error}`)
  console.log('btw ok:', btw.response.slice(0, 60))
  // MCP popover: the chat's own Claude Code lists its servers (read only here: on/off is saved for the folder).
  const mcp = await fetch(`${base}/api/desk/${id}/mcp`).then(r => r.json())
  assert.ok(Array.isArray(mcp) && mcp.every(m => typeof m.name === 'string' && typeof m.status === 'string'), `mcp list: ${JSON.stringify(mcp).slice(0, 200)}`)
  console.log('mcp ok:', mcp.length, 'servers')
  const cmds = await fetch(`${base}/api/sessions/${id}/skills`).then(r => r.json())
  assert.ok(cmds.some(c => c.name === 'btw'), '/btw is in the picker')
  assert.ok(cmds.some(c => c.name === 'compact' && c.kind === 'command'), 'built-in commands are listed')
  await post(`/api/desk/${id}/settings`, { effort: 'medium' })
  await wait(async () => (await detail(id)).session.desk?.effort === 'medium', 30000, 'effort switched')
  // Ultracode, off again before the next turn. If this fails after a Claude Code update, its rules changed.
  const ultra = on => wait(async () => { const k = (await detail(id)).session.desk; return !!k?.ultracode === on && k }, 30000, `Ultracode ${on ? 'on' : 'off'}`)
  await post(`/api/desk/${id}/settings`, { ultracode: true })
  await ultra(true)
  await post(`/api/desk/${id}/settings`, { effort: 'low' })
  await wait(async () => (await detail(id)).session.desk?.effort === 'low', 30000, 'effort low')
  await new Promise(r => setTimeout(r, 2000))
  assert.equal((await ultra(true)).effort, 'low', 'another effort leaves Ultracode on')
  await post(`/api/desk/${id}/settings`, { ultracode: false })
  await ultra(false)
  console.log('ultracode ok')

  await post(`/api/desk/${id}/settings`, { model: 'sonnet' })
  await wait(async () => /sonnet/.test((await detail(id)).session.desk?.model ?? ''), 30000, 'model switched')
  const replies = d.messages.filter(m => m.role === 'assistant').length
  await post(`/api/desk/${id}/send`, { text: 'Reply with the single word two.' })
  d = await wait(async () => { const x = await detail(id); return x.session.status === 'your_turn' && x.messages.filter(m => m.role === 'assistant').length > replies && x }, 90000, 'turn 2 done')
  assert.ok(d.messages.some(m => m.role === 'user' && /word two/.test(m.text)))
  console.log('turn 2 ok on', d.session.desk.model)

  await post(`/api/desk/${id}/send`, { text: 'Use your shell tool (Bash or PowerShell) to run exactly: sleep 40 . Then say done.' })
  await wait(async () => { const x = await detail(id); return ['running_tool', 'needs_approval'].includes(x.session.status) && x }, 60000, 'shell started')
  const p2 = (await detail(id)).session.openApproval
  if (p2) await approve(p2.id)
  await new Promise(r => setTimeout(r, 4000))
  const t0 = Date.now()
  await post(`/api/sessions/${id}/stop`)
  await wait(async () => ['your_turn', 'idle'].includes((await detail(id)).session.status), 20000, 'stopped after interrupt')
  console.log('interrupt ok after', Date.now() - t0, 'ms')

  await post(`/api/desk/${id}/close`)
  await wait(async () => (await detail(id)).session.status === 'ended', 20000, 'ended')

  // A closed chat (or one from before a server restart) resumes when a message is sent to it: same session id.
  const before = (await detail(id)).messages.filter(m => m.role === 'assistant').length
  await post(`/api/desk/${id}/send`, { text: 'What file did you create earlier? Reply with only its name.' })
  d = await wait(async () => { const x = await detail(id); return x.session.status === 'your_turn' && x.messages.filter(m => m.role === 'assistant').length > before && x }, 120000, 'resumed turn done')
  assert.equal(d.session.desk?.alive, true, 'the chat runs again')
  assert.match(d.messages.filter(m => m.role === 'assistant').at(-1).text, /desk\.txt/i, 'it remembers the earlier turns')
  console.log('resume ok')

  // /compact is shown while it runs, and does not stay when it is stopped.
  const compacting = async () => (await detail(id)).session.statusDetail === 'Compacting (/compact)'
  await post(`/api/desk/${id}/send`, { text: '/compact' })
  await wait(compacting, 10000, 'compacting shown')
  await post(`/api/sessions/${id}/stop`)
  await wait(async () => (await detail(id)).session.status === 'your_turn', 10000, 'compaction stopped')
  await new Promise(r => setTimeout(r, 1500))
  await post(`/api/desk/${id}/send`, { text: '/compact' })
  await wait(compacting, 10000, 'compacting shown again')
  await wait(async () => (await detail(id)).session.status === 'your_turn', 60000, 'compacted')
  console.log('compact ok')

  await post(`/api/desk/${id}/close`)
  await wait(async () => (await detail(id)).session.status === 'ended', 20000, 'ended again')
  const closed = (await fetch(`${base}/api/sessions/${id}/skills`).then(r => r.json())).map(c => c.name)
  assert.ok(closed.includes('compact') && closed.includes('autocompact'), 'a closed chat lists the commands too')
  const err = await forkFailed ?? await cardFailed ?? await lateFailed ?? await earlyFailed ?? await takeBackFailed ?? await sendNowFailed
  if (err) throw err
  console.log('desk test: OK')
} catch (err) {
  console.error(err)
  console.error('--- server log ---\n' + log.slice(-3000))
  process.exitCode = 1
} finally {
  stop()
  // The server holds its database open until it has exited.
  if (!process.exitCode) setTimeout(() => rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }), 1000)
}
