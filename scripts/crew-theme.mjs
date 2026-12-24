// Check a Crew theme before you publish it: node scripts/crew-theme.mjs <folder>
// Check every theme in the list (crew-themes.json) at the commit it names, downloaded from GitHub: node scripts/crew-theme.mjs --list
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkCrewTheme, crewRepo, CREW_LIMITS } from '../shared/crewTheme.ts'

const what = process.argv[2]
if (!what) { console.error('Usage: node scripts/crew-theme.mjs <folder with theme.json> | --list'); process.exit(2) }

async function check(read) {
  const { manifest, problems, warnings } = await checkCrewTheme(read)
  for (const p of problems) console.log(`PROBLEM  ${p}`)
  for (const w of warnings) console.log(`note     ${w}`)
  console.log(manifest ? `"${manifest.name}" is a good Crew theme.` : 'Not a good Crew theme yet.')
  return manifest
}
const fromGitHub = (repo, commit) => async (name) => {
  const res = await fetch(`https://raw.githubusercontent.com/${repo}/${commit}/${name}`, { redirect: 'error', signal: AbortSignal.timeout(60_000) })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${name}`)
  if (Number(res.headers.get('content-length')) > CREW_LIMITS.fileMb * 1048576) throw new Error(`${name} is larger than ${CREW_LIMITS.fileMb} MB`)
  return new Uint8Array(await res.arrayBuffer())
}

/** GitHub also shows commits of anyone's copy (fork) under the maker's address: the commit must be in the maker's own history. */
function isTheirs(repo, commit) {
  const dir = mkdtempSync(join(tmpdir(), 'crew-list-'))
  const git = (...a) => spawnSync('git', a, { stdio: 'ignore', timeout: 60_000 }).status === 0
  try {
    return git('clone', '--bare', '--quiet', '--single-branch', '--filter=tree:0', `https://github.com/${repo}`, dir) && git('-C', dir, 'merge-base', '--is-ancestor', commit, 'HEAD')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

let good = true
if (what === '--list') {
  for (const t of JSON.parse(readFileSync(new URL('../crew-themes.json', import.meta.url), 'utf8')).themes) {
    console.log(`\n${t.repo} @ ${t.commit.slice(0, 7)}`)
    if (!crewRepo(t.repo) || !/^[0-9a-f]{40}$/.test(t.commit)) { console.log('PROBLEM  a wrong address or commit'); good = false; continue }
    if (!isTheirs(t.repo, t.commit)) { console.log('PROBLEM  this commit is not in the main branch of that repository'); good = false; continue }
    const m = await check(fromGitHub(t.repo, t.commit)).catch((e) => { console.log(`PROBLEM  ${e.message}`); return null })
    if (m && m.licence !== t.licence) console.log(`PROBLEM  The list says licence "${t.licence}", its theme.json "${m.licence}"`)
    good &&= !!m && m.licence === t.licence
  }
} else {
  good = !!await check(async (name) => { try { return new Uint8Array(readFileSync(join(what, name))) } catch { return null } })
}
process.exitCode = good ? 0 : 1
