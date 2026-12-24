// Memory files that apply to a folder (`?cwd=`), in the order Claude Code loads them: user CLAUDE.md, then each folder
// from the drive down to cwd (CLAUDE.md, CLAUDE.local.md, .claude/CLAUDE.md, .claude/rules/*.md), then the auto-memory
// folder of that project (~/.claude/projects/<folder>/memory). Only files that exist. The code panel opens them.
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

interface MemoryFile { path: string, kind: 'user' | 'project' | 'local' | 'rules' | 'auto', size: number, mtime: number }

export default defineEventHandler((event) => {
  requireDashboardRead(event)
  const cwd = codePath(getQuery(event).cwd)
  const out: MemoryFile[] = []
  const add = (path: string, kind: MemoryFile['kind']) => {
    try { const st = statSync(path); if (st.isFile()) out.push({ path: path.replace(/\\/g, '/'), kind, size: st.size, mtime: st.mtimeMs }) } catch {}
  }
  const claudeDir = join(homedir(), '.claude')
  add(join(claudeDir, 'CLAUDE.md'), 'user')
  // C:/a/b → C:/, C:/a, C:/a/b
  const parts = cwd.replace(/\\/g, '/').replace(/\/+$/, '').split('/')
  for (let i = 1; i <= parts.length; i++) {
    const dir = parts.slice(0, i).join('/') + (i === 1 ? '/' : '')
    if (!/^[a-zA-Z]:\/?$/.test(dir) && dir.replace(/\\/g, '/').toLowerCase() === claudeDir.replace(/\\/g, '/').toLowerCase()) continue
    add(join(dir, 'CLAUDE.md'), 'project')
    add(join(dir, '.claude', 'CLAUDE.md'), 'project')
    add(join(dir, 'CLAUDE.local.md'), 'local')
    const rules = join(dir, '.claude', 'rules')
    try { for (const f of readdirSync(rules)) if (f.endsWith('.md')) add(join(rules, f), 'rules') } catch {}
  }
  // Auto memory: ~/.claude/projects/<cwd with every non-alphanumeric character as "-">/memory (case differs between hosts).
  const enc = cwd.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()
  try {
    const proj = readdirSync(join(claudeDir, 'projects')).find(n => n.toLowerCase() === enc)
    const mem = proj ? join(claudeDir, 'projects', proj, 'memory') : null
    if (mem && existsSync(mem)) {
      const files = readdirSync(mem).filter(f => f.endsWith('.md')).sort((a, b) => (a === 'MEMORY.md' ? -1 : b === 'MEMORY.md' ? 1 : a.localeCompare(b)))
      for (const f of files.slice(0, 200)) add(join(mem, f), 'auto')
    }
  } catch {}
  return out
})
