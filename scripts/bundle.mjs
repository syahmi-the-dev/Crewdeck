#!/usr/bin/env node
// Makes a release bundle for the system it runs on (ADR 0041): the build, the scripts that run beside it, the install
// and start files, and the official Node.js binary, in dist/crewdeck-<version>-<os>-<arch>/ and one archive beside it.
// Node.js is a binary per system and processor, so each bundle is made on the system it is for.
//   node scripts/bundle.mjs                 Node.js of the same version as the one running this
//   node scripts/bundle.mjs --node=24.15.0  another Node.js version (Crewdeck needs 24.15+, 26, or 22.22.3+)
//   node scripts/bundle.mjs --out=<dir>     somewhere else than dist/
//   node scripts/bundle.mjs --no-archive    the folder only
//   node scripts/bundle.mjs --repo=<owner/name>  the GitHub repository its updates come from (default: the "origin" remote)
// The only requests out are to nodejs.org, for the Node.js binary and its SHA-256 list.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPO, tarExe } from './release.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const option = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const say = msg => console.log(`[bundle] ${msg}`)
const fail = (msg) => { console.error(`\n[bundle] ${msg}`); process.exit(1) }

const OS = { win32: 'win', darwin: 'darwin', linux: 'linux' }[process.platform]
const ARCH = { x64: 'x64', arm64: 'arm64' }[process.arch]
if (!OS || !ARCH) fail(`No bundle for ${process.platform} ${process.arch}: Windows, macOS and Linux on x64 or arm64 only.`)
const win = OS === 'win'
const nodeVersion = (option('node') || process.versions.node).replace(/^v/, '')
if (!/^\d+\.\d+\.\d+$/.test(nodeVersion)) fail(`--node needs a version like 24.15.0, not "${nodeVersion}".`)
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const out = resolve(option('out') || join(root, 'dist'))
const name = `crewdeck-${version}-${OS}-${ARCH}`
const stage = join(out, name)

const run = (cmd, argv, opts = {}) => {
  const r = spawnSync(cmd, argv, { cwd: root, stdio: 'inherit', ...opts })
  if (r.status !== 0) fail(`${cmd} ${argv.join(' ')} failed (exit code ${r.status ?? r.error?.message}).`)
}

// ---- 1. build -------------------------------------------------------------------------------------------------------
if (!existsSync(join(root, 'node_modules'))) fail('Run "npm ci" first: the build needs the packages.')
rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
say(`Building into ${stage} (about a minute)`)
// Straight into the stage: never into .output, which a running Crewdeck may hold (CLAUDE.md §10).
run('npx nuxt build', [], { shell: true, env: { ...process.env, OBSERVER_BUILD_DIR: join(stage, '.output') } })

// Smaller, and no build machine's paths inside: no source maps, and only this system's database module (better-sqlite3
// ships one for every system).
for (const f of readdirSync(join(stage, '.output'), { recursive: true }).map(String)) if (f.endsWith('.map')) rmSync(join(stage, '.output', f))
const prebuilds = join(stage, '.output', 'server', 'node_modules', 'better-sqlite3', 'prebuilds')
const own = `${process.platform}-${process.arch}.node`
if (!existsSync(join(prebuilds, own))) fail(`The build has no database module for this system (${own}).`)
for (const f of readdirSync(prebuilds)) if (f !== own) rmSync(join(prebuilds, f))

// ---- 2. the files that run beside the build ---------------------------------------------------------------------------
const copy = (from, to = from) => cpSync(join(root, from), join(stage, to), { recursive: true })
for (const f of ['desk.mjs', 'deskHost.mjs', 'paths.mjs', 'release.mjs', 'setup.mjs', 'tray.mjs', 'tray.ps1', 'nextStepMcp.mjs']) copy(join('scripts', f))
for (const f of ['hook.mjs', 'install.mjs']) copy(join('hooks', f))
copy(join('shared', 'remoteLink.ts')) // scripts/deskHost.mjs imports it (Node reads TypeScript without types)
for (const f of ['crewdeck.ico', 'crewdeck.icns', 'favicon.svg']) copy(join('public', f)) // the shortcuts' icons (Linux: the SVG)
for (const f of ['LICENSE', 'README.md', 'CHANGELOG.md']) copy(f)
// No update file: a bundle does not update with Git (ADR 0041).
for (const f of ['install', 'start', 'uninstall']) copy(`${f}.${win ? 'cmd' : 'command'}`)

// ---- 3. Node.js -------------------------------------------------------------------------------------------------------
const dist = `https://nodejs.org/dist/v${nodeVersion}`
const file = `node-v${nodeVersion}-${OS}-${ARCH}.${win ? 'zip' : 'tar.gz'}`
const cache = join(out, '.cache')
mkdirSync(cache, { recursive: true })
const archive = join(cache, file)
const sums = await fetch(`${dist}/SHASUMS256.txt`).then(r => r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`)))
  .catch(e => fail(`The Node.js SHA-256 list was not downloaded (${e.message}). Check the version and the internet connection.`))
const want = sums.split('\n').map(l => l.trim().split(/\s+/)).find(([, f]) => f === file)?.[0]
if (!want) fail(`nodejs.org has no ${file} for Node.js ${nodeVersion}.`)
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex')
if (!existsSync(archive) || sha(archive) !== want) {
  say(`Downloading ${file}`)
  const res = await fetch(`${dist}/${file}`)
  if (!res.ok) fail(`${file} was not downloaded (HTTP ${res.status}).`)
  writeFileSync(archive, Buffer.from(await res.arrayBuffer()))
}
if (sha(archive) !== want) fail(`${file} does not match nodejs.org's SHA-256 list, so it was not used.`)
const unpacked = join(cache, file.replace(/\.(zip|tar\.gz)$/, ''))
rmSync(unpacked, { recursive: true, force: true })
run(tarExe(), ['-xf', archive, '-C', cache]) // bsdtar on Windows 10+ reads zip too
mkdirSync(join(stage, 'runtime', win ? '' : 'bin'), { recursive: true })
const node = join(stage, 'runtime', win ? 'node.exe' : join('bin', 'node'))
cpSync(join(unpacked, win ? 'node.exe' : join('bin', 'node')), node)
cpSync(join(unpacked, 'LICENSE'), join(stage, 'runtime', 'LICENSE'))
if (!win) chmodSync(node, 0o755)

// ---- 4. macOS: Apple silicon runs only signed code. Node.js is signed by its makers; an unsigned module gets an ad-hoc
// signature, which needs no Apple account.
if (OS === 'darwin') {
  const natives = readdirSync(join(stage, '.output'), { recursive: true }).map(String).filter(f => f.endsWith('.node'))
  for (const f of natives) {
    const path = join(stage, '.output', f)
    if (spawnSync('codesign', ['-v', path]).status !== 0) run('codesign', ['--force', '-s', '-', path])
  }
}

// ---- 5. the mark that this folder is a bundle (scripts/setup.mjs, hooks/install.mjs, scripts/desk.mjs read it) ---------
const gitOut = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout?.trim() || null
const commit = gitOut('rev-parse', 'HEAD')
// Where its updates come from (scripts/release.mjs): GitHub releases of this repository.
const repo = option('repo') || /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(gitOut('remote', 'get-url', 'origin') ?? '')?.[1] || null
if (repo && !REPO.test(repo)) fail(`--repo needs owner/name, not "${repo}".`)
if (!repo) say('No GitHub repository found (--repo=owner/name): this bundle will not find its updates.')
writeFileSync(join(stage, 'crewdeck-bundle.json'), `${JSON.stringify({ version, os: OS, arch: ARCH, node: nodeVersion, repo, commit, builtAt: new Date().toISOString() }, null, 2)}\n`)

// Smoke test: the bundled Node.js starts and is a version Crewdeck accepts.
run(node, [join(stage, 'scripts', 'setup.mjs'), 'check-node'])

// ---- 6. archive -------------------------------------------------------------------------------------------------------
if (args.includes('--no-archive')) say(`Done: ${stage}`)
else {
  const target = join(out, `${name}.${win ? 'zip' : 'tar.gz'}`)
  rmSync(target, { force: true })
  run(tarExe(), win ? ['-a', '-cf', target, '-C', out, name] : ['-czf', target, '-C', out, name])
  writeFileSync(`${target}.sha256`, `${sha(target)}  ${name}.${win ? 'zip' : 'tar.gz'}\n`)
  say(`Done: ${target}`)
}
