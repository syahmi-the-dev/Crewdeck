// Releases on GitHub, for a release bundle's updates (ADR 0041). Shared by the server (server/utils/update.ts: is there a
// newer one?) and scripts/setup.mjs (update --release=<version>: get it, check it, swap it in). Plain JavaScript, no
// packages: it runs in the bundle beside the build.
// CREWDECK_RELEASES_API replaces https://api.github.com (only scripts/releaseUpdate.test.mjs sets it).

export const API = () => (process.env.CREWDECK_RELEASES_API || 'https://api.github.com').replace(/\/+$/, '')
/** owner/name of a GitHub repository. */
export const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/
export const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/

const parts = v => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v))?.slice(1).map(Number) ?? null
/** Is version `a` newer than `b`? Anything that is not x.y.z is never newer. */
export function newer(a, b) {
  const x = parts(a)
  const y = parts(b)
  if (!x || !y) return false
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

/** The archive scripts/bundle.mjs makes for one system. */
export const archiveName = (version, os, arch) => `crewdeck-${version}-${os}-${arch}.${os === 'win' ? 'zip' : 'tar.gz'}`

const headers = { 'accept': 'application/vnd.github+json', 'user-agent': 'crewdeck-updater', 'x-github-api-version': '2022-11-28' }
export async function getJson(url) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) })
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
  return r.json()
}

/** A download address we accept: GitHub's own (it sends release files on to its file servers), or the test stand-in. */
export function trustedDownload(url) {
  try {
    const u = new URL(url)
    if (process.env.CREWDECK_RELEASES_API) return u.origin === new URL(API()).origin
    return u.protocol === 'https:' && u.hostname === 'github.com'
  } catch { return false }
}

/** Releases newer than this bundle that have its system's archive, newest first. Drafts and pre-releases are left out. */
export async function newerReleases(bundle) {
  const list = await getJson(`${API()}/repos/${bundle.repo}/releases?per_page=30`)
  return (Array.isArray(list) ? list : [])
    .filter(r => !r.draft && !r.prerelease && newer(r.tag_name, bundle.version))
    .map(r => ({ version: String(r.tag_name).replace(/^v/, ''), date: Date.parse(r.published_at) || 0, title: String(r.name || r.tag_name).trim(), assets: Array.isArray(r.assets) ? r.assets : [] }))
    .filter(r => r.assets.some(a => a.name === archiveName(r.version, bundle.os, bundle.arch)))
    .sort((a, b) => newer(a.version, b.version) ? -1 : newer(b.version, a.version) ? 1 : 0)
}
