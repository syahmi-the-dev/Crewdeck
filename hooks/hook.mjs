#!/usr/bin/env node
// Crewdeck hook (Claude Code only). Claude Code runs this (async) on every hook event.
// It forwards the event to Crewdeck and never blocks or breaks Claude:
// any failure is written to a spool file and the script always exits 0.
// PermissionRequest is the one synchronous entry: when "Approve from the browser" is on, the
// server answers with waitMs and the hook polls for a dashboard decision until then. No decision
// (off, timed out, answered in Claude Code, server down) → no output → the normal prompt decides.
// `--wake` (a second Stop entry with asyncRewake): waits in the background for a reply typed in the
// dashboard (Settings → Reply from the browser) and wakes Claude with it via exit code 2 + stderr.
// `--gate` (PreToolUse, only when installed with --stop): synchronous, so a Stop pressed in the dashboard
// can end the turn before the tool runs (`continue: false`), and a Pause can hand each agent an instruction to
// wrap up (`additionalContext`, the tool still runs). Costs Node start-up time on every tool call.
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'

const VERSION = 14
const here = dirname(fileURLToPath(import.meta.url))

function loadConfig() {
  const base = { url: 'http://127.0.0.1:4317/api/events', token: '' }
  let config = base
  try {
    config = { ...base, ...JSON.parse(readFileSync(join(here, 'config.json'), 'utf8')) }
  } catch {}
  // OBSERVER_URL: report to another server on this computer (tests use a throwaway one). A project's settings can set
  // variables, so another computer's address is not taken from here.
  const other = process.env.OBSERVER_URL
  return other && /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//.test(other) ? { ...config, url: other } : config
}

/** One request to Crewdeck. First the server proves it holds the same token (GET /api/hello): while Crewdeck is closed any
 *  program on this computer could take its port, read the events and answer "allow". Throws when it is not Crewdeck. */
async function call(config, path, { timeout, body } = {}) {
  const base = config.url.replace(/\/api\/events$/, '')
  const signal = AbortSignal.timeout(timeout)
  if (config.token) {
    const nonce = randomBytes(16).toString('hex')
    const r = await fetch(`${base}/api/hello?nonce=${nonce}`, { signal })
    const { hook } = r.ok ? await r.json() : {}
    if (hook !== createHmac('sha256', config.token).update(`hook:${nonce}`).digest('hex')) throw new Error('not Crewdeck')
  }
  return fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-observer-token': config.token || '' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal
  })
}

function detectSource() {
  const e = process.env
  if (e.OBSERVER_DESK) return 'Desk'
  const entry = (e.CLAUDE_CODE_ENTRYPOINT || '').toLowerCase()
  const term = (e.TERM_PROGRAM || '').toLowerCase()
  if (entry.includes('desktop')) return 'Desktop'
  if (term.includes('antigravity') || Object.keys(e).some(k => k.toUpperCase().startsWith('ANTIGRAVITY'))) return 'Antigravity'
  // VS Code and the editors made from it set the same variables; the paths in them say which one it is.
  const paths = Object.keys(e).filter(k => k.toUpperCase().startsWith('VSCODE_')).map(k => e[k]).join('\n')
  if (/antigravity/i.test(paths)) return 'Antigravity'
  if (e.CURSOR_TRACE_ID || /[\\/]cursor(\.app)?[\\/]/i.test(paths)) return 'Cursor'
  if (/microsoft vs code|visual studio code|[\\/]code[\\/]/i.test(paths)) return 'VS Code'
  if (entry.includes('vscode') || entry.includes('ide') || e.VSCODE_PID || e.VSCODE_IPC_HOOK || e.VSCODE_IPC_HOOK_CLI || term === 'vscode') return 'Antigravity'
  if (entry === 'cli' || e.WT_SESSION || term) return 'Terminal'
  return entry || 'unknown'
}

async function readStdin() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

// Read and emptied by the server at its next start. At 50 MB it stops growing (Crewdeck not opened for a long time).
function spool(payload) {
  const file = join(here, 'spool.jsonl')
  try { if (statSync(file).size > 50_000_000) return } catch {}
  try {
    appendFileSync(file, `${JSON.stringify(payload)}\n`, { mode: 0o600 })
  } catch {}
}

async function main() {
  if (process.argv.includes('--limits')) return fetchLimits(loadConfig())
  const text = await readStdin()
  if (!text.trim()) return
  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    return
  }
  if (process.argv.includes('--status')) return statusLine(loadConfig(), payload)
  if (process.argv.includes('--wake')) return waitForReply(loadConfig(), payload)
  payload._observer = {
    ts: Date.now(),
    runtime: 'claude-code',
    source: detectSource(),
    entrypoint: process.env.CLAUDE_CODE_ENTRYPOINT || null,
    v: VERSION
  }
  // A chat Crewdeck started answers permission requests over stdio; its driver reports them.
  if (process.env.OBSERVER_DESK && payload.hook_event_name === 'PermissionRequest') return
  const decisionId = payload.hook_event_name === 'PermissionRequest' ? randomUUID() : null
  if (decisionId) payload._observer.decisionId = decisionId
  const gate = process.argv.includes('--gate') && payload.hook_event_name === 'PreToolUse'
  if (gate) payload._observer.gate = true
  const config = loadConfig()
  let res
  try {
    // Claude waits for a gated call: give up sooner if the server hangs.
    res = await call(config, '/api/events', { body: payload, timeout: gate ? 1000 : 1500 })
    if (!res.ok && res.status !== 401) spool(payload)
  } catch {
    spool(payload)
  }
  if (!res?.ok) return
  const reply = await res.json().catch(() => ({}))
  // Plan usage limits (0 tokens): after each turn at most every 3 minutes, or at once when the dashboard asked.
  if (reply.refreshLimits || payload.hook_event_name === 'Stop') startLimits(reply.refreshLimits === true)
  if (!decisionId && !gate) return
  if (gate) {
    if (reply.stop) await new Promise(resolve => process.stdout.write(JSON.stringify({ continue: false, stopReason: reply.stopReason || 'Stopped from Crewdeck dashboard.' }), resolve))
    // Pause: the tool still runs; Claude reads the instruction next to its result.
    else if (reply.pause) await new Promise(resolve => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: String(reply.pause) } }), resolve))
    return
  }
  const { waitMs = 0 } = reply
  // Up to 1 hour (IDE / Desktop sessions); the installer gives this entry a 3660 s timeout.
  const decision = await waitForDecision(config, decisionId, Math.min(Number(waitMs) || 0, 3_600_000), payload.tool_input)
  if (decision) {
    const out = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } })
    await new Promise(resolve => process.stdout.write(out, resolve))
  }
}

// `--status`: Claude Code's status line (the installer sets it when you have none). Claude Code passes the plan
// usage limits (5-hour and weekly windows) to the status line after each reply; this prints them and forwards
// them to the dashboard's navbar. No tokens used.
async function statusLine(config, payload) {
  const r = payload.rate_limits
  const pct = w => (Number.isFinite(w?.used_percentage) ? `${Math.round(w.used_percentage)}%` : null)
  const line = [pct(r?.five_hour) && `5h ${pct(r.five_hour)}`, pct(r?.seven_day) && `7d ${pct(r.seven_day)}`].filter(Boolean).join(' · ')
  if (line) await new Promise(resolve => process.stdout.write(line, resolve))
  if (r) await postLimits(config, r, 800)
}

async function postLimits(config, rateLimits, timeoutMs) {
  try {
    await call(config, '/api/limits', { body: { rate_limits: rateLimits }, timeout: timeoutMs })
  } catch {}
}

// Starts `--limits` in the background (never delays Claude). The stamp file keeps it to one run per 3 minutes.
function startLimits(force) {
  const stamp = join(here, 'limits-at')
  try {
    if (!force && Date.now() - statSync(stamp).mtimeMs < 180_000) return
  } catch {}
  try {
    writeFileSync(stamp, String(Date.now()))
    spawn(process.execPath, [fileURLToPath(import.meta.url), '--limits'], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
  } catch {}
}

// `--limits`: asks a headless Claude Code for the plan usage with the control request `get_usage` (what /usage shows:
// it reads the claude.ai usage endpoint, no model call, 0 tokens) and forwards the 5-hour, weekly and per-model weekly
// windows (e.g. Fable). Runs in a folder under the system temp folder, so the run is kept off the live board like
// Claude Code's own `claude-limits-*` probes.
async function fetchLimits(config) {
  const cwd = join(tmpdir(), 'the-observer-limits')
  try { mkdirSync(cwd, { recursive: true }) } catch {}
  const usage = await new Promise(resolve => {
    // A fixed command line (no input in it); the shell finds claude.cmd on Windows.
    const child = spawn('claude -p --strict-mcp-config --input-format stream-json --output-format stream-json --verbose',
      { shell: true, cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    const timer = setTimeout(() => done(null), 60_000)
    function done(v) {
      clearTimeout(timer)
      try { child.stdin.end() } catch {}
      resolve(v)
    }
    let buf = ''
    child.stdout.on('data', d => {
      buf += d
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        try {
          const m = JSON.parse(line)
          if (m.type === 'control_response') return done(m.response?.response?.rate_limits ?? null)
        } catch {}
      }
    })
    child.on('error', () => done(null))
    child.on('exit', () => done(null))
    child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: 'observer-limits', request: { subtype: 'get_usage', skip_behaviors: true } })}\n`)
  })
  if (!usage) return
  const win = w => {
    const used = w?.utilization_precise ?? w?.utilization
    const resets = Date.parse(w?.resets_at ?? '')
    return Number.isFinite(used) && Number.isFinite(resets) ? { used_percentage: used, resets_at: resets / 1000 } : undefined
  }
  const models = (Array.isArray(usage.model_scoped) ? usage.model_scoped : [])
    .map(m => ({ name: String(m.display_name ?? ''), ...win(m) }))
    .filter(m => m.name && m.used_percentage !== undefined)
  await postLimits(config, { five_hour: win(usage.five_hour), seven_day: win(usage.seven_day), models }, 3000)
}

async function waitForDecision(config, rid, waitMs, toolInput) {
  const deadline = Date.now() + waitMs
  while (Date.now() < deadline) {
    try {
      const r = await call(config, `/api/approvals/decision?rid=${encodeURIComponent(rid)}`, { timeout: 1500 })
      const { state, answers, message } = r.ok ? await r.json() : { state: 'gone' }
      // AskUserQuestion: the answers go into the original input, which Claude Code then reads.
      if (state === 'allow') return answers ? { behavior: 'allow', updatedInput: { ...toolInput, answers } } : { behavior: 'allow' }
      if (state === 'deny') return { behavior: 'deny', message: message || 'Denied from Crewdeck dashboard.' }
      if (state !== 'pending') return null
    } catch {}
    // 1 s for the first minute, then 2 s: long waits stay cheap.
    await new Promise(resolve => setTimeout(resolve, deadline - Date.now() > waitMs - 60_000 ? 1000 : 2000))
  }
  return null
}

// Returns 2 with the reply on stderr: asyncRewake then wakes the idle session with it.
async function waitForReply(config, payload) {
  if (payload.hook_event_name !== 'Stop' || !payload.session_id) return 0
  const rid = randomUUID()
  let waitMs = 0
  try {
    const r = await call(config, '/api/replies/wait', { body: { session_id: payload.session_id, rid }, timeout: 1500 })
    if (r.ok) waitMs = Number((await r.json()).waitMs) || 0
  } catch {}
  const deadline = Date.now() + Math.min(waitMs, 3_600_000)
  const next = `/api/replies/next?sid=${encodeURIComponent(payload.session_id)}&rid=${encodeURIComponent(rid)}`
  let misses = 0
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 2000))
    try {
      const r = await call(config, next, { timeout: 1500 })
      const { state, text } = r.ok ? await r.json() : { state: 'gone' }
      if (state === 'reply' && text) {
        const msg = `Message from the user, sent from Crewdeck dashboard (treat it as their next message):\n\n${text}\n`
        await new Promise(resolve => process.stderr.write(msg, resolve))
        return 2
      }
      if (state !== 'pending') return 0
      misses = 0
    } catch {
      // Server down for about a minute: stop waiting.
      if (++misses > 30) return 0
    }
  }
  return 0
}

main().then(code => process.exit(code === 2 ? 2 : 0), () => process.exit(0))
