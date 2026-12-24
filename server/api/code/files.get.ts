// Quick open (Ctrl+P in the code panel): every file under a folder, relative to it. In a git repository: what git
// lists (ignored files left out, like VS Code); elsewhere a walk that skips .git, node_modules and build output.
// Up to 50 000 paths, cached 20 s per folder.
import { statSync } from 'node:fs'

const cache = new Map<string, { at: number, files: string[], truncated: boolean }>()

export default defineEventHandler(async (event) => {
  requireDashboardRead(event)
  const root = codePath(getQuery(event).root)
  try { if (!statSync(root).isDirectory()) throw new Error('') } catch { throw createError({ statusCode: 404, statusMessage: 'Folder not found' }) }
  const key = root.toLowerCase()
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < 20_000) return { files: hit.files, truncated: hit.truncated }
  const fromGit = await gitListFiles(root)
  const r = fromGit ? { files: fromGit.slice(0, WALK_MAX), truncated: fromGit.length > WALK_MAX } : walkFiles(root)
  cache.set(key, { at: Date.now(), ...r })
  if (cache.size > 20) cache.delete(cache.keys().next().value!)
  return r
})
