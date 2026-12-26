// A release bundle's update (ADR 0041) without GitHub or Crewdeck itself: a small stand-in bundle in a temp folder is
// updated with `setup.mjs update --release` from a local server that answers like GitHub's releases API.
// No network, no Claude calls, nothing outside a temp folder; a few seconds.
// Run: node scripts/releaseUpdate.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const repo = resolve(import.meta.dirname, '..')
const work = mkdtempSync(join(tmpdir(), 'crewdeck-release-'))
const OS = { win32: 'win', darwin: 'darwin', linux: 'linux' }[process.platform]
const ARCH = process.arch
const win = OS === 'win'
const nodeFile = win ? 'runtime/node.exe' : 'runtime/bin/node'
const ext = win ? 'zip' : 'tar.gz'
const nameOf = v => `crewdeck-${v}-${OS}-${ARCH}`

/** A stand-in bundle: the real setup.mjs, paths.mjs and release.mjs; everything else small text files. */
function makeBundle(dir, version, { hookFails = false, node = 'node-a' } = {}) {
  const put = (f, text) => { mkdirSync(join(dir, f, '..'), { recursive: true }); writeFileSync(join(dir, f), text) }
  for (const f of ['setup.mjs', 'paths.mjs', 'release.mjs']) cpSync(join(repo, 'scripts', f), join(dir, 'scripts', f))
  put('scripts/desk.mjs', `// desk ${version}\n`)
  put('hooks/hook.mjs', `// hook ${version}\n`)
  put('hooks/install.mjs', hookFails ? 'process.exit(1)\n' : `import { writeFileSync } from 'node:fs'\nwriteFileSync('hook-ran', ${JSON.stringify(version)})\n`)
  put('.output/server/index.mjs', `// server ${version}\n`)
  put(nodeFile, node)
  put('runtime/LICENSE', 'node licence\n')
  put(`start.${win ? 'cmd' : 'command'}`, 'start\n')
  put('crewdeck-bundle.json', JSON.stringify({ version, os: OS, arch: ARCH, node: '1', repo: 'test/crewdeck' }))
}
const sha = b => createHash('sha256').update(b).digest('hex')
const keyPair = () => generateKeyPairSync('ed25519')
const ours = keyPair()
const theirs = keyPair()
const pub = ours.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

// Releases: 1.1.0 (good), 1.2.0 (bad checksum), 1.3.0 (its hook installer fails), a draft, a pre-release, an old one,
// and one without this system's archive.
const files = new Map()
function release(version, opts = {}) {
  const src = join(work, 'src', version)
  makeBundle(join(src, nameOf(version)), version, opts)
  const archive = join(work, `${nameOf(version)}.${ext}`)
  const r = spawnSync(win ? `${process.env.SystemRoot || 'C:\\Windows'}\\System32\\tar.exe` : 'tar', win ? ['-a', '-cf', archive, '-C', src, nameOf(version)] : ['-czf', archive, '-C', src, nameOf(version)])
  assert.equal(r.status, 0, String(r.stderr))
  const bytes = readFileSync(archive)
  files.set(`${nameOf(version)}.${ext}`, bytes)
  files.set(`${nameOf(version)}.${ext}.sha256`, Buffer.from(`${opts.badSum ? sha(Buffer.from('x')) : sha(bytes)}  ${nameOf(version)}.${ext}\n`))
  if (opts.signer) files.set(`${nameOf(version)}.${ext}.sig`, Buffer.from(`${sign(null, bytes, opts.signer.privateKey).toString('base64')}\n`))
}
release('1.1.0', { node: 'node-b' })
release('1.2.0', { badSum: true })
release('1.3.0', { hookFails: true })
release('1.4.0', { signer: ours })
release('1.5.0', { signer: theirs })

const server = createServer((req, res) => {
  const base = `http://127.0.0.1:${server.address().port}`
  const assets = v => [`${nameOf(v)}.${ext}`, `${nameOf(v)}.${ext}.sha256`, `${nameOf(v)}.${ext}.sig`].filter(n => files.has(n)).map(name => ({ name, browser_download_url: `${base}/dl/${name}` }))
  const rel = (v, extra = {}) => ({ tag_name: `v${v}`, name: `Crewdeck ${v}`, published_at: '2026-12-26T00:00:00Z', draft: false, prerelease: false, assets: assets(v), ...extra })
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)) }
  const url = new URL(req.url, base)
  if (url.pathname === '/repos/test/crewdeck/releases') return send(200, [rel('1.1.0'), rel('9.0.0', { draft: true }), rel('8.0.0', { prerelease: true }), rel('0.9.0'), { ...rel('2.0.0'), assets: [] }])
  const tag = /^\/repos\/test\/crewdeck\/releases\/tags\/v(.+)$/.exec(url.pathname)
  if (tag) return send(200, rel(tag[1]))
  const dl = /^\/dl\/(.+)$/.exec(url.pathname)
  if (dl && files.has(dl[1])) { res.writeHead(200); return res.end(files.get(dl[1])) }
  send(404, { message: 'Not Found' })
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
process.env.CREWDECK_RELEASES_API = `http://127.0.0.1:${server.address().port}`
process.env.CREWDECK_RELEASE_KEYS = '' // the list below: no key, whatever scripts/release.mjs holds by then
const env = { ...process.env, HOME: work, USERPROFILE: work }

const copy = join(work, 'copy')
const read = f => readFileSync(join(copy, f), 'utf8')
// keys: the public keys this version knows (CREWDECK_RELEASE_KEYS); '' = none, so only the SHA-256 is checked.
const update = (v, keys = '') => new Promise(resolve => {
  // Asynchronous: the stand-in server answers in this same process.
  import('node:child_process').then(({ spawn }) => {
    const p = spawn(process.execPath, ['scripts/setup.mjs', 'update', `--release=${v}`], { cwd: copy, env: { ...env, CREWDECK_RELEASE_KEYS: keys } })
    let out = ''
    p.stdout.on('data', d => out += d)
    p.stderr.on('data', d => out += d)
    p.on('exit', status => resolve({ status, out }))
  })
})
const fresh = () => { rmSync(copy, { recursive: true, force: true }); makeBundle(copy, '1.0.0') }

let failed = 0
async function test(name, fn) {
  try { await fn(); console.log(`ok   ${name}`) } catch (err) { failed++; console.log(`FAIL ${name}\n     ${String(err.message).split('\n').join('\n     ')}`) }
}
const { newer, newerReleases, signedByUs, trustedDownload } = await import('./release.mjs')

await test('versions: x.y.z compared part by part; anything else is never newer', () => {
  assert.equal(newer('1.10.0', '1.9.9'), true)
  assert.equal(newer('v2.0.0', '1.99.99'), true)
  assert.equal(newer('1.0.0', '1.0.0'), false)
  assert.equal(newer('1.0.0-beta', '0.1.0'), false)
})

await test('the list: newer, finished releases with this system\'s archive only', async () => {
  const list = await newerReleases({ version: '1.0.0', os: OS, arch: ARCH, repo: 'test/crewdeck' })
  assert.deepEqual(list.map(r => r.version), ['1.1.0'])
})

await test('downloads only from the API\'s own host', () => {
  assert.equal(trustedDownload(`${process.env.CREWDECK_RELEASES_API}/dl/x`), true)
  assert.equal(trustedDownload('https://example.com/x'), false)
})

await test('an update: new files in place, the build as .output-next, the new Node.js beside the old one, the hook run', async () => {
  fresh()
  const r = await update('1.1.0')
  assert.equal(r.status, 0, r.out)
  assert.equal(JSON.parse(read('crewdeck-bundle.json')).version, '1.1.0')
  assert.equal(read('scripts/desk.mjs'), '// desk 1.1.0\n')
  assert.equal(read('.output/server/index.mjs'), '// server 1.0.0\n', 'the running build is left for the launcher')
  assert.equal(read('.output-next/server/index.mjs'), '// server 1.1.0\n')
  assert.equal(read(nodeFile), 'node-b')
  assert.equal(read(nodeFile.replace(/node(\.exe)?$/, 'node.old$1')), 'node-a')
  assert.equal(read('hook-ran'), '1.1.0')
  assert.equal(existsSync(join(copy, '.update-next')) || existsSync(join(copy, '.update-old')), false)
})

await test('a wrong checksum: nothing changed', async () => {
  fresh()
  const r = await update('1.2.0')
  assert.notEqual(r.status, 0)
  assert.match(r.out, /does not match its SHA-256/)
  assert.equal(JSON.parse(read('crewdeck-bundle.json')).version, '1.0.0')
  assert.equal(existsSync(join(copy, '.output-next')), false)
})

await test('a step that fails after the swap: the old version is back', async () => {
  fresh()
  const r = await update('1.3.0')
  assert.notEqual(r.status, 0)
  assert.match(r.out, /the version you had is back/)
  assert.equal(JSON.parse(read('crewdeck-bundle.json')).version, '1.0.0')
  assert.equal(read('hooks/install.mjs').includes('writeFileSync'), true)
  assert.equal(read(nodeFile), 'node-a')
  assert.equal(existsSync(join(copy, '.output-next')), false)
})

await test('a version that is not x.y.z, or not released: refused, nothing changed', async () => {
  fresh()
  assert.notEqual((await update('1.1')).status, 0)
  const r = await update('7.7.7')
  assert.notEqual(r.status, 0)
  assert.equal(JSON.parse(read('crewdeck-bundle.json')).version, '1.0.0')
})

await test('with a key: a release signed with it goes in', async () => {
  fresh()
  const r = await update('1.4.0', pub)
  assert.equal(r.status, 0, r.out)
  assert.match(r.out, /Signature checked/)
  assert.equal(JSON.parse(read('crewdeck-bundle.json')).version, '1.4.0')
})

await test('with a key: an unsigned release, or one signed with another key, is refused and nothing changes', async () => {
  fresh()
  let r = await update('1.1.0', pub)
  assert.notEqual(r.status, 0)
  assert.match(r.out, /is not signed, so it was not used/)
  r = await update('1.5.0', pub)
  assert.notEqual(r.status, 0)
  assert.match(r.out, /not signed with Crewdeck's key/)
  assert.equal(JSON.parse(read('crewdeck-bundle.json')).version, '1.0.0')
  assert.equal(existsSync(join(copy, '.output-next')), false)
})

await test('the signing script: its .sig checks out with the public key it prints', () => {
  const file = join(work, 'x.bin')
  writeFileSync(file, 'release bytes')
  const r = spawnSync(process.execPath, [join(repo, 'scripts', 'sign-release.mjs'), file], { env: { ...process.env, CREWDECK_RELEASE_KEY: ours.privateKey.export({ type: 'pkcs8', format: 'pem' }) }, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, new RegExp(`Public key: ${pub.replace(/[+/]/g, '\\$&')}`))
  assert.equal(signedByUs(readFileSync(file), readFileSync(`${file}.sig`, 'utf8'), [pub]), true)
  assert.equal(signedByUs(Buffer.from('other bytes'), readFileSync(`${file}.sig`, 'utf8'), [pub]), false)
})

server.close()
rmSync(work, { recursive: true, force: true })
if (failed) { console.log(`\n${failed} failed`); process.exit(1) }
