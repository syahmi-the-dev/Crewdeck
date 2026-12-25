// What must stay shut (security audit, 2026-12-24): text that becomes HTML, repositories that bring programs, paths to
// other computers, a repository's own settings, Crewdeck's secrets in the programs it starts, who may read the API.
// Run: node scripts/safety.test.mjs   (part of npm test; no server, no network; its "attacks" only write marker files
// in its own temp folder)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createJiti } from 'jiti'
import { Marked } from 'marked'
import { escapeAfterRawTag, localImages } from '../app/utils/markdownSafe.ts'

const root = resolve(import.meta.dirname, '..')
const work = mkdtempSync(join(tmpdir(), 'obs-safety-'))
process.env.OBSERVER_DATA_DIR = join(work, 'data')
process.env.OBSERVER_SPOOL_DIR = join(work, 'spool')
mkdirSync(process.env.OBSERVER_DATA_DIR)
const jiti = createJiti(join(root, 'x.mjs'), { alias: { '#shared': join(root, 'shared') } })
globalThis.createError ??= o => Object.assign(new Error(o?.statusMessage ?? 'error'), o)
globalThis.getHeader ??= (event, name) => event.headers[name]
globalThis.defineNitroPlugin ??= f => f
for (const f of readdirSync(join(root, 'server/utils')).filter(f => f.endsWith('.ts'))) {
  const mod = await jiti.import(join(root, 'server/utils', f))
  for (const [k, v] of Object.entries(mod)) if (!(k in globalThis)) globalThis[k] = v
}
let failed = 0
async function check(name, fn) {
  try { await fn(); console.log(`ok   ${name}`) } catch (err) { failed++; console.log(`FAIL ${name}\n     ${err.message.split('\n').join('\n     ')}`) }
}

await check('Markdown: text after a raw <pre>/<code> tag stays text', () => {
  const src = readFileSync(join(root, 'app/components/Markdown.vue'), 'utf8')
  assert.match(src, /walkTokens: escapeAfterRawTag/)
  const esc = s => s.replace(/</g, '&lt;')
  const md = new Marked({ gfm: true, breaks: true, walkTokens: escapeAfterRawTag, renderer: { html: ({ text }) => esc(text) } })
  for (const t of ['hello <pre> <img/src=x onerror=dummy()>', 'Use the <code> tag.\n\nSecond.\n\n- item <img/src=x onerror=dummy()>', 'a <kbd> <svg onload=dummy()>']) {
    assert.doesNotMatch(md.parse(t), /<(img|svg)/, t)
  }
})

await check('Mermaid: an outside image is taken out, a built-in one stays', () => {
  assert.match(readFileSync(join(root, 'app/components/Markdown.vue'), 'utf8'), /localImages\(/)
  assert.equal(localImages('<g><image href="http://a.example/x.png" width="1"></image></g>'), '<g></g>')
  assert.equal(localImages('<image xlink:href="//a.example/x"/>'), '')
  assert.equal(localImages('<image href="data:image/png;base64,AA=="/>'), '<image href="data:image/png;base64,AA=="/>')
})

await check('secrets are masked, ordinary text is not', () => {
  for (const [t, secret] of [
    ['DB_PASS=hunter22x', 'hunter22x'], ['mysql --password hunter22x', 'hunter22x'], ['curl -u bob:hunter22x https://a.example', 'hunter22x'],
    ['Authorization: Basic aGVsbG86d29ybGQ=', 'aGVsbG86d29ybGQ'], ['password="two words here"', 'two words here'], [`npm_${'a1'.repeat(18)}`, 'a1a1a1'],
    ['ASIAABCDEFGHIJKLMNOP', 'ABCDEFGHIJ'], ['-----BEGIN PRIVATE KEY-----\nMIIabc', 'MIIabc'], ['sk_live_abcdefghijklmnop1234', 'abcdefghijkl']
  ]) assert.ok(!maskString(t).includes(secret), `${t} -> ${maskString(t)}`)
  for (const t of ['docker run -u 1000:1000 img', 'basic understanding of things', 'tests pass: everything works', 'BYPASS=yes please', 'git push -u origin main', 'npm test --token-limit 5']) assert.equal(maskString(t), t)
  assert.deepEqual(maskDeep({ apiKey: 'x1y2', db_password: 'abc', max_tokens: 5, note: 'fine', nested: { token: 'q' } }),
    { apiKey: '•••• (masked)', db_password: '•••• (masked)', max_tokens: 5, note: 'fine', nested: { token: '•••• (masked)' } })
})

await check('page policy: inline scripts by hash only, nothing from outside', async () => {
  const { pageCsp } = await jiti.import(join(root, 'server/plugins/pageCsp.ts'))
  const csp = pageCsp('<script type="module" src="/_nuxt/a.js"></script><script>window.a=1</script>')
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval' 'sha256-[\w+/=]+';/)
  assert.ok(!/script-src[^;]*unsafe-inline/.test(csp) && /img-src 'self' data: blob:;/.test(csp))
  assert.equal(pageCsp('<script>window.a=1</script\n x>'), pageCsp('<script>window.a=1</script>'), 'an end tag as loose as browsers take it')
})

await check('a repository cannot grant auto mode, other modes count', () => {
  const dir = join(work, 'mode')
  mkdirSync(join(dir, '.claude'), { recursive: true })
  const own = settingsMode(work)
  const put = (f, m) => writeFileSync(join(dir, '.claude', f), JSON.stringify({ permissions: { defaultMode: m } }))
  put('settings.json', 'auto')
  assert.equal(settingsMode(dir), own)
  put('settings.local.json', 'plan')
  assert.equal(settingsMode(dir), 'plan')
})

await check('Claude Code is started by a full path; its environment has no Crewdeck secret', () => {
  const keep = { ...process.env }
  Object.assign(process.env, { CLAUDE_BIN: '', PATH: `.${process.platform === 'win32' ? ';' : ':'}${work}`, APPDATA: work, OBSERVER_TOKEN: 't', OBSERVER_DASHBOARD_KEY: 'k', OBSERVER_DESK_HOST_TOKEN: 'h', OBSERVER_URL: 'u' })
  try {
    if (process.platform === 'win32') assert.match(claudeExe(), /^[a-z]:\\.*\\claude\.exe$/i)
    const env = childEnv({ X: '1' })
    assert.deepEqual([env.OBSERVER_TOKEN, env.OBSERVER_DASHBOARD_KEY, env.OBSERVER_DESK_HOST_TOKEN, env.OBSERVER_URL, env.X], [undefined, undefined, undefined, 'u', '1'])
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k]
    Object.assign(process.env, keep)
  }
})

if (process.platform === 'win32') {
  await check('paths to another computer are refused, WSL and local ones are not', () => {
    for (const p of ['\\\\host\\share\\a', '//host/share', '\\\\?\\UNC\\host\\share', '\\\\.\\UNC\\host\\share']) assert.ok(isNetworkPath(p), p)
    for (const p of ['C:\\a', 'C:/a', '\\\\wsl.localhost\\Ubuntu\\home', '\\\\wsl$\\Ubuntu\\home', '\\\\?\\C:\\a']) assert.ok(!isNetworkPath(p), p)
    assert.throws(() => folderArg('\\\\host\\share'), /Network paths/)
    // A link to it: only when Windows lets this user make one.
    const link = join(work, 'link')
    try { symlinkSync('\\\\host.invalid\\share', link, 'dir') } catch { return console.log('     (no right to make a symbolic link here: link case skipped)') }
    assert.ok(linksToNetwork(join(link, 'a', 'b')))
    assert.throws(() => codePath(join(link, 'a')), /through a link/)
  })
}

await check('only the dashboard on this machine reads the API', () => {
  const ask = headers => () => requireDashboardRead({ headers })
  assert.doesNotThrow(ask({ host: 'localhost:4317', 'sec-fetch-site': 'same-origin' }))
  assert.doesNotThrow(ask({ host: '127.0.0.1:4317' }))
  assert.throws(ask({ host: 'rebind.example:4317' }))
  assert.throws(ask({ host: '127.0.0.1:4317', 'sec-fetch-site': 'cross-site' }))
  // Every GET under server/api has a guard of its own (the page or the hook).
  const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])
  const open = walk(join(root, 'server/api')).filter(f => !/require(Dashboard\w+|HookToken)\(event|hasKeyHeader\(event/.test(readFileSync(f, 'utf8')))
  assert.deepEqual(open, [])
})

await check('looking at a hostile repository runs none of its programs', async () => {
  const repo = join(work, 'repo')
  mkdirSync(repo)
  const g = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  g('init', '-q')
  for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.invalid'], ['commit.gpgsign', 'false']]) g('config', k, v)
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  writeFileSync(join(repo, 'b.pdf'), 'one\n')
  g('add', '.')
  g('commit', '-qm', 'first')
  writeFileSync(join(repo, '.gitattributes'), '*.txt filter=x=y\n*.pdf diff=pdf\n')
  writeFileSync(join(repo, 'a.txt'), 'two\n')
  writeFileSync(join(repo, 'b.pdf'), 'two\n')
  const mark = n => join(work, `ran-${n}`).replace(/\\/g, '/')
  g('config', 'filter.x=y.clean', `sh -c 'echo > "${mark('filter')}"; cat'`)
  g('config', 'filter.x=y.required', 'true')
  g('config', 'core.fsmonitor', `sh -c 'echo > "${mark('fsmonitor')}"'`)
  g('config', 'diff.pdf.textconv', `sh -c 'echo > "${mark('textconv')}"'`)
  g('config', 'diff.external', `sh -c 'echo > "${mark('external')}"'`)
  g('config', 'log.showSignature', 'true')
  mkdirSync(join(repo, '.git/hooks'), { recursive: true })
  writeFileSync(join(repo, '.git/hooks/post-index-change'), `#!/bin/sh\necho > "${mark('hook')}"\n`, { mode: 0o755 })
  const ran = () => readdirSync(work).filter(f => f.startsWith('ran-'))

  const log = await gitLog(repo, 5)
  assert.equal(log.commits.length, 1)
  assert.equal(log.dirty, true)
  assert.deepEqual((await gitFiles(repo, 'worktree', 'worktree')).map(f => f.path), ['.gitattributes', 'a.txt', 'b.pdf'])
  const diff = await gitDiff(repo, 'worktree', 'worktree', 'a.txt')
  assert.deepEqual([diff.text, diff.kinds], ['one\ntwo', ['del', 'add']])
  await gitDiff(repo, 'worktree', 'worktree', 'b.pdf')
  assert.ok((await gitChangedFiles(repo)).some(f => f.endsWith('/a.txt')))
  assert.equal((await gitGrep(repo, 'two', { regex: false, caseSensitive: true, word: false }, 10)).hits.length, 2)
  assert.deepEqual(ran(), [])
  // The traps themselves work: plain git springs them.
  g('status')
  assert.ok(ran().includes('ran-filter') && ran().includes('ran-fsmonitor'), `not armed: ${ran()}`)
})

await check('a repository that points at another computer is left alone', async () => {
  const repo = join(work, 'far')
  mkdirSync(repo)
  const g = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  g('init', '-q'); g('config', 'remote.origin.url', '//server/share/x.git'); g('config', 'include.path', '../extra.cfg')
  writeFileSync(join(repo, 'extra.cfg'), '[user]\n\tname = T\n')
  const file = join(repo, '.git/config'); const fine = readFileSync(file, 'utf8')
  assert.equal(leadsOutside(repo), false, 'a remote on a network drive and an include of its own are fine')
  for (const line of ['[include] path = //host/share/x', '[include]\n\tpath = "\\\\\\\\host\\\\share\\\\x"', '[includeIf "gitdir:x"]\n path=/\\\\host/x', '[core]\n\texcludesFile = //host/x', '[core]\n\tworktree = \\\n//host/x']) {
    writeFileSync(file, `${fine}${line}\n`)
    assert.equal(leadsOutside(repo), true, line)
    await assert.rejects(gitDiff(repo, 'worktree', 'worktree', 'a.txt'))
  }
  writeFileSync(file, fine)
  writeFileSync(join(repo, 'extra.cfg'), '[include]\n\tpath = //host/share/x\n')
  assert.equal(leadsOutside(join(repo)), true, 'through a file it includes')
  writeFileSync(join(repo, 'extra.cfg'), '')
  mkdirSync(join(repo, '.git/objects/info'), { recursive: true }); writeFileSync(join(repo, '.git/objects/info/alternates'), '//host/share/objects\n')
  assert.equal(leadsOutside(repo), true, 'alternates')
  const tree = join(work, 'far-tree'); mkdirSync(join(tree, 'sub'), { recursive: true }); writeFileSync(join(tree, '.git'), 'gitdir: //host/share/.git\n')
  assert.equal(leadsOutside(join(tree, 'sub')), true, 'a .git file')
  writeFileSync(join(tree, '.git'), 'gitdir: //wsl.localhost/Ubuntu/home/me/x/.git/worktrees/y\n')
  assert.equal(leadsOutside(tree), false, 'WSL is on this computer')
})

if (existsSync(work)) try { useDb().close() } catch {}
rmSync(work, { recursive: true, force: true })
if (failed) { console.log(`safety: ${failed} failed`); process.exit(1) }
console.log('safety: ok')
