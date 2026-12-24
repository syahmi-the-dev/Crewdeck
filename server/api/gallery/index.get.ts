// Gallery: files Claude wrote or edited (Write/Edit, from files_changed) that can be shown rendered or opened in an
// app, newest first, one row per file. ?session= or ?project= narrows it; ?group=design|image|model|doc filters the kind.
// Files a script made are there when the shell command or its output named them (reducer `scriptFiles`), or, in a git
// repo, when `git status` shows them changed during the call (reducer `recordRepoFiles`), or when they are in a folder
// the user's messages name (reducer `recordPromptFolders`).
import { statSync } from 'node:fs'
import type { GalleryGroup, GalleryItem } from '#shared/types'
import { GALLERY_GROUP, previewKind } from '#shared/types'

export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const q = getQuery(event)
  const where: string[] = []
  const args: unknown[] = []
  if (typeof q.session === 'string' && q.session) { where.push('f.session_id = ?'); args.push(q.session) }
  if (typeof q.project === 'string' && q.project) { where.push('s.project_id = ?'); args.push(q.project) }
  const group = (['design', 'image', 'model', 'doc'] as const).includes(q.group as GalleryGroup) ? q.group as GalleryGroup : null
  const rows = useDb().prepare(`
    SELECT f.path, f.tool, f.ts, f.session_id AS sessionId, s.title AS sessionTitle, s.project_id AS projectId,
           p.root_path AS root, COALESCE(p.display_name, p.name) AS projectName
    FROM files_changed f JOIN sessions s ON s.id = f.session_id JOIN projects p ON p.id = s.project_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY f.ts DESC LIMIT 20000`).all(...args) as { path: string, tool: string, ts: number, sessionId: string, sessionTitle: string | null, projectId: string, root: string, projectName: string }[]

  const seen = new Set<string>()
  const items: GalleryItem[] = []
  for (const r of rows) {
    const key = r.path.replace(/\\/g, '/').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (isBackgroundProject(r.projectId)) continue
    const kind = previewKind(r.path)
    if (!kind || (group && GALLERY_GROUP[kind] !== group)) continue
    let size: number | null = null
    try { size = statSync(codePath(r.path)).size } catch {}
    let url: string | null = null
    if (kind !== 'office' && kind !== 'scene' && size !== null) { try { url = previewUrl(codePath(r.path), r.root) } catch {} }
    items.push({
      path: r.path, name: r.path.split(/[\\/]/).pop() ?? r.path, kind, url, ts: r.ts, tool: r.tool,
      sessionId: r.sessionId, sessionTitle: r.sessionTitle, projectId: r.projectId, projectName: r.projectName,
      exists: size !== null, size
    })
    if (items.length >= 300) break
  }
  return items
})
