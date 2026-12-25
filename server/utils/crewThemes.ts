// Crew themes (ADR 0037): characters made by others, in place of the robots. Installed into <data folder>/crew-themes/<id>.
// A theme is data: it is checked (shared/crewTheme.ts) before anything is kept, nothing in it runs, and nothing is
// downloaded before a click; opening the window only asks GitHub for the stars. A new version from GitHub is kept beside the old one
// (its commit is part of the id); a folder read again replaces itself, and only when it is good.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { checkCrewTheme, checkManifest, crewRepo, CREW_LIMITS, CREW_RANDOM, type CrewListEntry, type CrewTheme, type CrewThemes } from '#shared/crewTheme'
import shipped from '../../crew-themes.json'

const ID = /^[a-z0-9][a-z0-9._@-]{0,150}$/
const REPO = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/
const SHA = /^[0-9a-f]{40}$/
const MAX = CREW_LIMITS.fileMb * 1048576

const root = () => join(dataDir(), 'crew-themes')
const refuse = (statusMessage: string, problems: string[] = [], statusCode = 422) => createError({ statusCode, statusMessage, data: { problems } })
const repoId = (repo: string) => repo.toLowerCase().replace('/', '--')
const sameRepo = (t: CrewTheme, repo: string) => t.repo?.toLowerCase() === repo.toLowerCase()
const themeList = () => (shipped.themes as (Partial<CrewListEntry> & Pick<CrewListEntry, 'repo' | 'commit'>)[]).flatMap((t): CrewListEntry[] => {
  const named = crewRepo(t.repo)
  return named && SHA.test(t.commit) ? [{ description: '', licence: '', ...named, ...t }] : []
}).sort((a, b) => a.name.localeCompare(b.name))

interface Installed { repo: string | null, folder: string | null, commit: string | null, files?: string, version: string, warnings: string[] }

function readInstalled(id: string): CrewTheme | null {
  try {
    const dir = join(root(), id)
    const about = JSON.parse(readFileSync(join(dir, 'installed.json'), 'utf8')) as Installed
    const { manifest } = checkManifest(readFileSync(join(dir, 'theme.json'), 'utf8'))
    if (!manifest || ![manifest.captain, manifest.helper].every(f => !f || existsSync(join(dir, f)))) return null
    return { ...manifest, ...about, id, hash: (about.commit ?? about.files ?? '').slice(0, 7) }
  } catch { return null }
}

export function crewThemes(): CrewThemes {
  const ids = existsSync(root()) ? readdirSync(root()).filter(n => ID.test(n)) : []
  const installed = ids.map(readInstalled).filter((t): t is CrewTheme => !!t).sort((a, b) => a.name.localeCompare(b.name) || parseInt(b.version, 36) - parseInt(a.version, 36)) // of one theme the last installed first
  const have = (id: string) => (id === CREW_RANDOM || installed.some(t => t.id === id) ? id : '')
  const s = getSettings()
  return {
    current: { captain: have(s.crewTheme), bolt: have(s.crewSubagentTheme) },
    installed,
    list: themeList().map(t => ({ ...t, id: repoId(t.repo), installed: installed.some(i => i.commit === t.commit && sameRepo(i, t.repo)) }))
  }
}

/** Main agents (`captain`) and subagents (`bolt`) each have their own choice; one that is not given stays. */
export function setCrewTheme(choice: { captain?: unknown, bolt?: unknown }): CrewThemes {
  for (const id of [choice.captain, choice.bolt]) {
    if (id !== undefined && id !== '' && id !== CREW_RANDOM && !(typeof id === 'string' && ID.test(id) && readInstalled(id))) throw refuse('This Crew theme is not installed', [], 404)
  }
  saveSettings({ ...(choice.captain !== undefined ? { crewTheme: choice.captain as string } : {}), ...(choice.bolt !== undefined ? { crewSubagentTheme: choice.bolt as string } : {}) })
  return crewThemes()
}

export function removeCrewTheme(id: string): CrewThemes {
  if (!ID.test(id) || !existsSync(join(root(), id))) throw refuse('This Crew theme is not installed', [], 404)
  const s = getSettings()
  saveSettings({ crewTheme: s.crewTheme === id ? '' : s.crewTheme, crewSubagentTheme: s.crewSubagentTheme === id ? '' : s.crewSubagentTheme })
  rmSync(join(root(), id), { recursive: true, force: true })
  return crewThemes()
}

/** A model or sound of an installed theme, for the page. */
export function crewThemeFile(id: string, name: string): string {
  const t = ID.test(id) ? readInstalled(id) : null
  if (!t || ![t.captain, t.helper, ...Object.values(t.sounds)].includes(name)) throw refuse('Not a file of an installed Crew theme', [], 404)
  return join(root(), id, name)
}

/** One GitHub address, no redirect elsewhere, and no more than a theme may weigh. */
async function get(url: string, headers: Record<string, string> = {}): Promise<Uint8Array | null> {
  const res = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(60_000) }).catch(() => { throw refuse('GitHub could not be reached. Check the internet connection.', [], 502) })
  if (res.status === 404 || res.status === 422) return null
  if (res.status === 403 || res.status === 429) throw refuse('GitHub answers no more requests for now. Try again in an hour.', [], 502)
  if (!res.ok || !res.body) throw refuse(`GitHub answered with an error (${res.status}). Try again later.`, [], 502)
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length
    if (size > MAX) throw refuse(`A file of this theme is larger than ${CREW_LIMITS.fileMb} MB`)
    parts.push(part)
  }
  return new Uint8Array(Buffer.concat(parts))
}

let stars: { at: number, of: Record<string, number> } = { at: 0, of: {} }
/** GitHub stars of the listed and installed themes, by lowercase owner/name. One request for all, at most once in 10 minutes; without an answer the last ones stay. */
export async function crewStars(): Promise<Record<string, number>> {
  if (Date.now() - stars.at < 600_000) return stars.of
  stars.at = Date.now()
  const { list, installed } = crewThemes()
  const repos = [...new Set([...list, ...installed].flatMap(t => (t.repo ? [t.repo.toLowerCase()] : [])))].slice(0, 100)
  if (!repos.length) return stars.of
  try {
    const answer = await get(`https://api.github.com/search/repositories?per_page=100&q=${repos.map(r => `repo:${r}`).join('+')}`, { accept: 'application/vnd.github+json' })
    const { items } = JSON.parse(new TextDecoder().decode(answer ?? new Uint8Array())) as { items: { full_name: string, stargazers_count: number }[] }
    stars.of = Object.fromEntries(items.map(i => [i.full_name.toLowerCase(), Number(i.stargazers_count) || 0]))
  } catch { /* offline or no more requests for now */ }
  return stars.of
}

/** Windows refuses to move a folder while the virus scanner reads the files just written in it: again, for up to 2 seconds. */
async function move(from: string, to: string) {
  for (let left = 10; ; left--) {
    try { return renameSync(from, to) } catch (e: any) { if (!left || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e }
    await new Promise(r => setTimeout(r, 200))
  }
}

let busy = false
/** From the list or a GitHub address (`repo`), or from a folder of this computer. The same source again = look for a new version. */
export async function installCrewTheme(body: { repo?: unknown, folder?: unknown }): Promise<{ id: string, unchanged: boolean, themes: CrewThemes }> {
  if (busy) throw refuse('Another Crew theme is being installed. Try again in a moment.', [], 409)
  busy = true
  try {
    let id: string
    let commit: string | null = null
    let repo: string | null = null
    let folder: string | null = null
    let older = false
    let read: (name: string) => Promise<Uint8Array | null>
    if (body.folder != null) {
      const dir = codePath(body.folder)
      if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw refuse('There is no such folder', [], 404)
      folder = dir
      id = `folder--${basename(dir).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 80) || 'theme'}`
      read = async (name) => {
        const file = codePath(join(dir, name))
        const st = statSync(file, { throwIfNoEntry: false })
        if (!st?.isFile()) return null
        if (st.size > MAX) throw refuse(`${name} is larger than ${CREW_LIMITS.fileMb} MB`)
        return new Uint8Array(await readFile(file))
      }
    } else {
      const m = REPO.exec(String(body.repo ?? '').trim())
      if (!m) throw refuse('Give the address of a GitHub repository: https://github.com/owner/name', [], 400)
      repo = `${m[1]}/${m[2]}`
      id = repoId(repo)
      // A listed theme: the version that was looked at. Another one: its newest.
      const listed = themeList().find(t => repoId(t.repo) === id)
      const newest = listed ? null : await get(`https://api.github.com/repos/${repo}/commits/HEAD`, { accept: 'application/vnd.github.sha' })
      commit = listed?.commit ?? (newest ? new TextDecoder().decode(newest).trim() : null)
      if (!commit || !SHA.test(commit)) throw refuse('This repository was not found. It must be public and have files in it.', [], 404)
      const themes = crewThemes()
      const versions = themes.installed.filter(t => sameRepo(t, repo!))
      const have = versions.find(t => t.commit === commit)
      if (have) return { id: have.id, unchanged: true, themes }
      older = versions.length > 0
      id += `@${commit.slice(0, 7)}`
      read = name => get(`https://raw.githubusercontent.com/${repo}/${commit}/${name}`)
    }
    if (!ID.test(id)) throw refuse('This name cannot be used', [], 400)

    const { manifest, problems, warnings, files } = await checkCrewTheme(read)
    if (!manifest) throw refuse(older || readInstalled(id) ? 'The new version is not a good Crew theme: the one you have stays' : 'This is not a good Crew theme: nothing was installed', problems)

    if (repo && !crewRepo(repo)) warnings.push('Its repository is not called "crewdeck-theme-…". The theme list takes only that name.')

    // Beside the old one first, then swapped.
    const [dir, fresh, old] = [join(root(), id), join(root(), `.new-${id}`), join(root(), `.old-${id}`)]
    rmSync(fresh, { recursive: true, force: true })
    rmSync(old, { recursive: true, force: true })
    mkdirSync(fresh, { recursive: true })
    const print = createHash('sha256')
    for (const name of ['theme.json', manifest.captain, manifest.helper, ...Object.values(manifest.sounds)]) {
      if (!name) continue
      const data = name === 'theme.json' ? JSON.stringify(manifest) : files[name]! // what was checked, not what came
      print.update(data)
      writeFileSync(join(fresh, name), data)
    }
    writeFileSync(join(fresh, 'installed.json'), JSON.stringify({ repo, folder, commit, files: print.digest('hex'), version: Date.now().toString(36), warnings } satisfies Installed))
    if (existsSync(dir)) await move(dir, old)
    try { await move(fresh, dir) } catch (e) { if (existsSync(old)) await move(old, dir); throw e }
    rmSync(old, { recursive: true, force: true })
    return { id, unchanged: false, themes: crewThemes() }
  } finally { busy = false }
}
