// See a Crew theme without starting Crewdeck, for a maker or their AI agent: every animation as a row of still pictures, drawn
// the way Crewdeck draws it, in the colour of its status. The small circle on the left is the size Crewdeck shows.
// Also says how many animations each status has, and which ones jump when they repeat.
//   node scripts/crew-theme-pictures.mjs <folder with theme.json> [--only=Wave,Sit] [--out=<folder>]
// Needs `npm ci` in Crewdeck's folder, and the browser of Crewdeck's window (Edge; on a Mac also Chrome). Nothing is sent out.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { build } from 'vite'
import { checkCrewTheme, CREW_FALLBACK } from '../shared/crewTheme.ts'
import { appBrowser } from './paths.mjs'

const args = process.argv.slice(2)
const folder = args.find(a => !a.startsWith('--'))
const option = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const stop = (msg) => { console.error(msg); process.exit(1) }
if (!folder) stop('Usage: node scripts/crew-theme-pictures.mjs <folder with theme.json> [--only=Name,Name] [--out=<folder>]')
const browser = appBrowser() ?? stop('No browser found to draw with: Microsoft Edge on Windows; Chrome, Edge, Brave or Chromium on a Mac.')

const { manifest, problems, files } = await checkCrewTheme(async (name) => { try { return new Uint8Array(readFileSync(join(folder, name))) } catch { return null } })
if (!manifest) stop(problems.map(p => `PROBLEM  ${p}`).join('\n'))
const kinds = manifest.helper ? ['captain', 'bolt'] : ['captain']
const only = (option('only') ?? '').split(',').filter(Boolean)
const known = kinds.flatMap(k => Object.values(k === 'bolt' ? manifest.helperAnimations : manifest.animations).flat())
for (const n of only) if (!known.includes(n)) stop(`theme.json uses no animation called "${n}". It uses: ${[...new Set(known)].join(', ')}`)

const MAIN = ['thinking', 'running_tool', 'waiting_subagent', 'needs_approval', 'your_turn', 'failed', 'unresponsive', 'idle', 'ended']
const SUB = ['thinking', 'planning', 'typing', 'hammering', 'searching', 'needs_approval', 'completed', 'failed', 'stopped']
for (const kind of kinds) {
  const has = kind === 'bolt' ? manifest.helperAnimations : manifest.animations
  const from = s => [s, ...CREW_FALLBACK[s]].find(x => has[x]?.length)
  console.log(`${kind === 'bolt' ? 'helper ' : 'captain'}  ${(kind === 'bolt' ? SUB : MAIN).map(s => (from(s) === s ? `${s} ${has[s].length}` : `${s} ${from(s) ? `borrows ${from(s)}` : 'none'}`)).join(', ')}`)
}

const root = resolve(import.meta.dirname, '..')
const [{ output }] = [await build({
  configFile: false, root, publicDir: false, logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' },
  resolve: { alias: { '#shared': join(root, 'shared'), '~': join(root, 'app') } },
  build: { write: false, minify: false, lib: { entry: join(root, 'scripts', 'crewPictures.page.ts'), formats: ['iife'], name: 'crewPictures' } }
})].flat()
const page = output.find(o => o.type === 'chunk').code

const out = resolve(option('out') ?? join(tmpdir(), 'crew-theme-pictures', basename(resolve(folder))))
mkdirSync(out, { recursive: true })
let finish
const finished = new Promise((r) => { finish = r })
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  if (req.method === 'POST') {
    const parts = []
    for await (const p of req) parts.push(p)
    const body = Buffer.concat(parts)
    const name = /^\/picture\/((?:captain|helper)-\d+\.png)$/.exec(path)?.[1]
    if (name) { writeFileSync(join(out, name), body); console.log(join(out, name)) }
    if (path === '/note') { console.log(`JUMP     ${body}`); process.exitCode = 1 }
    res.end()
    if (path === '/done') finish(String(body))
    return
  }
  const model = /^\/api\/crew-themes\/preview\/([\w.-]+)$/.exec(path)?.[1]
  if (path === '/') { res.setHeader('content-type', 'text/html'); return res.end('<!doctype html><meta charset="utf-8"><script src="/page.js"></script>') }
  if (path === '/page.js') { res.setHeader('content-type', 'text/javascript'); return res.end(page) }
  if (path === '/job') return res.end(JSON.stringify({ theme: { ...manifest, id: 'preview', version: '1' }, kinds, only }))
  if (model && files[model]) return res.end(files[model])
  res.statusCode = 404
  res.end()
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const profile = mkdtempSync(join(tmpdir(), 'crew-pictures-'))
const child = spawn(browser, ['--headless=new', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' })
child.on('error', e => finish(e.message))
const slow = setTimeout(() => finish('No answer from the browser after 2 minutes.'), 120_000)
const problem = await finished
clearTimeout(slow)
const gone = new Promise(r => child.once('exit', r))
child.kill()
server.closeAllConnections()
server.close()
await Promise.race([gone, new Promise(r => setTimeout(r, 3000))])
try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) } catch { /* the browser still holds a file: the system cleans its temp folder */ }
if (problem) stop(`PROBLEM  ${problem}`)
