// The Update button's work without Crewdeck itself: a small copy (scripts/setup.mjs with a stand-in `nuxt` and hook
// installer) is cloned from a local repository and updated with `setup.mjs update --in-app`; server/utils/update.ts
// reads the same clone. No network, no Claude calls, nothing outside a temp folder; about half a minute (npm).
// Run: node scripts/update.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createJiti } from 'jiti'

const repo = resolve(import.meta.dirname, '..')
const work = mkdtempSync(join(tmpdir(), 'crewdeck-update-'))
const origin = join(work, 'origin')
const copy = join(work, 'copy')
// Its own home folder, so "is the installed hook the same" never looks at the real one.
const env = { ...process.env, HOME: work, USERPROFILE: work, GIT_CONFIG_GLOBAL: join(work, 'gitconfig'), npm_config_cache: join(work, 'npm') }
writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\n\tname = Test\n\temail = test@example.invalid\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n')
const sh = (cwd, command) => { const r = spawnSync(command, { cwd, env, shell: true, encoding: 'utf8' }); assert.equal(r.status, 0, `${command}\n${r.stdout}${r.stderr}`); return r.stdout.trim() }
const put = (file, text) => writeFileSync(join(origin, file), text)
const publish = (message) => { sh(origin, 'git add -A'); sh(origin, `git commit -q -m "${message}"`); return sh(origin, 'git rev-parse HEAD') }
const head = () => sh(copy, 'git rev-parse HEAD')
const update = to => spawnSync(process.execPath, ['scripts/setup.mjs', 'update', `--in-app=${to}`], { cwd: copy, env, encoding: 'utf8' })
const has = file => existsSync(join(copy, file))

for (const d of ['scripts', 'hooks', 'nuxt', 'extra']) mkdirSync(join(origin, d), { recursive: true })
for (const f of ['setup.mjs', 'paths.mjs']) cpSync(join(repo, 'scripts', f), join(origin, 'scripts', f))
put('.gitignore', 'node_modules\n.output*\nhook-ran\n')
put('hooks/hook.mjs', '// 1\n')
put('hooks/install.mjs', `import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
writeFileSync('hook-ran', '')
mkdirSync(homedir() + '/.the-observer', { recursive: true })
cpSync('hooks/hook.mjs', homedir() + '/.the-observer/hook.mjs')
`)
// `nuxt build`: copies app.txt into the build folder, or fails when it says so.
put('nuxt/package.json', '{"name":"nuxt","version":"1.0.0","bin":{"nuxt":"cli.js"}}')
put('nuxt/cli.js', `#!/usr/bin/env node
const fs = require('fs')
const app = fs.readFileSync('app.txt', 'utf8')
if (app.includes('BROKEN')) { console.error('stand-in build error'); process.exit(1) }
fs.mkdirSync(process.env.OBSERVER_BUILD_DIR || '.output', { recursive: true })
fs.writeFileSync((process.env.OBSERVER_BUILD_DIR || '.output') + '/app.txt', app)
`)
put('extra/package.json', '{"name":"extra","version":"1.0.0"}')
put('package.json', '{"name":"crewdeck","private":true,"dependencies":{"nuxt":"file:nuxt"}}')
put('app.txt', 'one')
// npm makes a package's bin executable: committed so from the start, or on macOS and Linux Git would see the stand-in's
// cli.js as changed and the update would (rightly) refuse a folder with uncommitted changes.
chmodSync(join(origin, 'nuxt', 'cli.js'), 0o755)
sh(work, 'git init -q origin')
sh(origin, 'npm install --package-lock-only --offline --no-audit --no-fund')
const v1 = publish('one')
sh(work, 'git clone -q origin copy')
sh(copy, 'npm ci --offline --no-audit --no-fund')

const jiti = createJiti(join(repo, 'x.mjs'), { alias: { '#shared': join(repo, 'shared') } })
const { readUpdate } = await jiti.import(join(repo, 'server/utils/update.ts'))
process.env.GIT_CONFIG_GLOBAL = env.GIT_CONFIG_GLOBAL

let failed = 0
async function check(name, fn) {
  try { await fn(); console.log(`ok   ${name}`) } catch (err) { failed++; console.log(`FAIL ${name}\n     ${err.message.split('\n').join('\n     ')}`) }
}
let v2, v3, v4

await check('nothing new: no commits, not blocked', async () => {
  const u = await readUpdate(copy)
  assert.deepEqual([u.commits, u.target, u.blocked, u.error], [[], null, null, null])
})
await check('a new commit is found, with its subject', async () => {
  put('app.txt', 'two')
  v2 = publish('two	with a tab')
  const u = await readUpdate(copy)
  assert.equal(u.commits.length, 1)
  assert.equal(u.commits[0].subject, 'two with a tab')
  assert.equal(u.target, v2)
  assert.equal(u.blocked, null)
})
await check('uncommitted changes and own commits block it; a file Git does not know does not', async () => {
  writeFileSync(join(copy, 'note.txt'), 'mine')
  assert.equal((await readUpdate(copy, false)).blocked, null)
  writeFileSync(join(copy, 'app.txt'), 'edited')
  assert.match((await readUpdate(copy, false)).blocked, /uncommitted/)
  sh(copy, 'git commit -q -a -m mine')
  assert.match((await readUpdate(copy, false)).blocked, /commits of its own/)
  sh(copy, 'git reset -q --hard HEAD~1')
})
await check('update: the build lands beside the running one, packages stay, the hook is installed', () => {
  mkdirSync(join(copy, '.output'))
  const r = update(v2)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(head(), v2)
  assert.equal(readFileSync(join(copy, '.output-next', 'app.txt'), 'utf8'), 'two')
  assert.equal(has('.output/app.txt'), false)
  assert.match(r.stdout, /Packages\r?\nNo change/)
  assert.equal(has('hook-ran'), true) // none was installed yet
})
await check('new packages are installed; an unchanged hook is left alone', () => {
  rmSync(join(copy, 'hook-ran'))
  put('package.json', '{"name":"crewdeck","private":true,"dependencies":{"nuxt":"file:nuxt","extra":"file:extra"}}')
  sh(origin, 'npm install --package-lock-only --offline --no-audit --no-fund')
  v3 = publish('three')
  sh(copy, 'git fetch -q')
  const r = update(v3)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.equal(has('node_modules/extra'), true)
  assert.equal(has('hook-ran'), false)
})
await check('a build that fails: old code and old packages are back, the hook is untouched', () => {
  put('app.txt', 'BROKEN')
  put('hooks/hook.mjs', '// 2\n')
  put('package.json', '{"name":"crewdeck","private":true,"dependencies":{"nuxt":"file:nuxt"}}')
  sh(origin, 'npm install --package-lock-only --offline --no-audit --no-fund')
  v4 = publish('four')
  sh(copy, 'git fetch -q')
  const r = update(v4)
  assert.notEqual(r.status, 0)
  assert.match(r.stdout, /the version you had is back/)
  assert.equal(head(), v3)
  assert.equal(sh(copy, 'git status --porcelain --untracked-files=no'), '')
  assert.equal(has('node_modules/extra'), true)
  assert.equal(has('hook-ran'), false)
})
await check('only the version asked for is installed, not one that came online since', () => {
  put('app.txt', 'five')
  const v5 = publish('five')
  put('app.txt', 'six')
  publish('six')
  sh(copy, 'git fetch -q')
  assert.equal(update(v5).status, 0)
  assert.equal(head(), v5)
  assert.equal(has('hook-ran'), true) // the hook changed with "four"
})
await check('a target that is not a commit hash is refused', () => {
  assert.notEqual(update('main').status, 0)
})
await check('unreachable repository: an error, and what is already known stays', async () => {
  sh(copy, `git remote set-url origin "${join(work, 'gone').replaceAll('\\', '/')}"`)
  const u = await readUpdate(copy)
  assert.match(u.error, /could not be read/)
  assert.equal(u.commits.length, 1)
})
await check('not a clone, and a branch that follows nothing: blocked', async () => {
  mkdirSync(join(copy, 'inner'))
  assert.match((await readUpdate(join(copy, 'inner'))).blocked, /git clone/)
  sh(copy, 'git switch -q -c own')
  assert.match((await readUpdate(copy)).blocked, /follows none/)
})

rmSync(work, { recursive: true, force: true, maxRetries: 5 })
console.log(failed ? `\n${failed} failed` : '\nupdate test: OK')
process.exit(failed ? 1 : 0)
