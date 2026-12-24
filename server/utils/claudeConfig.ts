// Settings → Claude Code: what Claude Code loads in a folder, read-only. Skills, agents, output styles and MCP servers
// come from a probe (a short headless Claude Code start, no model call: `initialize` + `mcp_status`), plugins from
// `claude plugin list --json`, hooks from the settings files. Nothing here changes Claude Code's configuration.
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ClaudeInventory, McpServerInfo } from '#shared/types'

/** Claude Code's `mcp_status` list → what the dashboard shows. Command lines and URLs are masked (they can hold keys). */
export function toMcpServers(list: unknown): McpServerInfo[] {
  if (!Array.isArray(list)) return []
  return list.filter(s => typeof s?.name === 'string').map((s) => {
    const c = s.config ?? {}
    const target = typeof c.url === 'string' ? c.url : typeof c.command === 'string' ? [c.command, ...(Array.isArray(c.args) ? c.args : [])].join(' ') : null
    return {
      name: s.name,
      status: String(s.status ?? 'unknown'),
      scope: s.scope ?? null,
      transport: s.transport ?? c.type ?? null,
      tools: Array.isArray(s.tools) ? s.tools.length : null,
      target: target ? maskTrim(target, 300) : null,
      error: typeof s.error === 'string' ? maskTrim(s.error, 500) : null,
    }
  })
}

/** initialize + mcp_status. Servers still connecting say "pending": ask again a second later, up to 10 times. */
function probeInventory(cwd: string): Promise<{ init: any, mcp: unknown }> {
  let init: any = null
  let mcp: unknown = []
  let tries = 0
  return probeClaude(cwd, 20_000, () => ({ init, mcp }),
    send => send('init', { subtype: 'initialize' }),
    (r, send, finish) => {
      if (r.request_id === 'init') {
        init = r.subtype === 'success' ? r.response : null
        send('mcp0', { subtype: 'mcp_status' })
      } else if (String(r.request_id).startsWith('mcp')) {
        mcp = r.response?.mcpServers ?? []
        if ((mcp as any[]).some(s => s?.status === 'pending') && ++tries < 10) setTimeout(() => send(`mcp${tries}`, { subtype: 'mcp_status' }), 1000)
        else finish({ init, mcp })
      }
    })
}

function pluginList(cwd: string): Promise<ClaudeInventory['plugins']> {
  return new Promise((resolve, reject) => {
    // By its full path, no shell: cmd.exe would run a `claude.cmd` lying in the folder that is only being looked at.
    execFile(claudeExe(), ['plugin', 'list', '--json'], { cwd, env: childEnv(), timeout: 30_000, windowsHide: true, maxBuffer: 4_000_000 }, (err, out) => {
      if (err) return reject(err)
      try {
        const list = JSON.parse(out)
        resolve((Array.isArray(list) ? list : []).filter(p => typeof p?.id === 'string').map(p => ({
          id: p.id,
          name: String(p.displayName || p.name || p.id),
          summary: String(p.summary ?? p.description ?? ''),
          version: p.version && p.version !== 'unknown' ? String(p.version) : null,
          scope: p.scope ?? null,
          enabled: p.enabled === true,
          builtin: p.id.endsWith('@builtin'),
          category: p.category ?? null,
        })))
      } catch (e) { reject(e) }
    })
  })
}

/** name → file for the user's and the folder's own skills (`skills/<dir>/SKILL.md`) and agents (`.md` files under `agents/`), so
 *  Settings can open them in the code panel. The name is the file's frontmatter `name:`, else the folder/file name.
 *  The folder's own files win over the user's, as in Claude Code. Plugin skills and agents are not looked up. */
function ownFiles(cwd: string): { skills: Map<string, string>, agents: Map<string, string> } {
  const skills = new Map<string, string>()
  const agents = new Map<string, string>()
  const nameOf = (file: string, fallback: string) => {
    try { return /^---[\s\S]*?^name:\s*["']?([^"'\r\n]+?)["']?\s*$/m.exec(readFileSync(file, 'utf8').slice(0, 4000))?.[1] ?? fallback } catch { return fallback }
  }
  const walk = (dir: string, depth: number): string[] => {
    let out: string[] = []
    try {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const f = join(dir, e.name)
        if (e.isDirectory() && depth < 3) out = out.concat(walk(f, depth + 1))
        else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(f)
      }
    } catch {}
    return out
  }
  for (const base of [join(homedir(), '.claude'), join(cwd, '.claude')]) { // later wins: the folder's own
    try {
      for (const e of readdirSync(join(base, 'skills'), { withFileTypes: true })) {
        if (!e.isDirectory()) continue
        const f = join(base, 'skills', e.name, 'SKILL.md')
        if (!existsSync(f)) continue
        skills.set(nameOf(f, e.name), f.replace(/\\/g, '/'))
      }
    } catch {}
    for (const f of walk(join(base, 'agents'), 0)) agents.set(nameOf(f, f.split(/[\\/]/).pop()!.replace(/\.md$/i, '')), f.replace(/\\/g, '/'))
  }
  return { skills, agents }
}

/** Hook entries from ~/.claude/settings.json and the folder's .claude/settings(.local).json (plugin hooks are not listed). */
function hooksIn(cwd: string): ClaudeInventory['hooks'] {
  const files = [['user', join(homedir(), '.claude', 'settings.json')], ['project', join(cwd, '.claude', 'settings.json')], ['local', join(cwd, '.claude', 'settings.local.json')]] as const
  const out: ClaudeInventory['hooks'] = []
  const seen = new Set<string>()
  for (const [scope, file] of files) {
    if (seen.has(file.toLowerCase())) continue // the home folder's project file is the user file
    seen.add(file.toLowerCase())
    let hooks: any
    try { hooks = JSON.parse(readFileSync(file, 'utf8'))?.hooks } catch { continue }
    if (!hooks || typeof hooks !== 'object') continue
    for (const [event, groups] of Object.entries(hooks)) {
      for (const g of Array.isArray(groups) ? groups : []) {
        for (const h of Array.isArray(g?.hooks) ? g.hooks : []) {
          const cmd = String(h?.command ?? h?.url ?? h?.prompt ?? h?.type ?? '')
          out.push({ event, matcher: g.matcher || null, command: maskTrim(cmd, 300) ?? '', scope, file: file.replace(/\\/g, '/'), observer: /\.the-observer[\\/]hook\.mjs/.test(cmd) })
        }
      }
    }
  }
  return out
}

/** Permission rules (allow / ask / deny), default mode and extra folders from the same settings files, read-only. */
function permissionsIn(cwd: string): ClaudeInventory['permissions'] {
  const files = [['user', join(homedir(), '.claude', 'settings.json')], ['project', join(cwd, '.claude', 'settings.json')], ['local', join(cwd, '.claude', 'settings.local.json')]] as const
  const out: ClaudeInventory['permissions'] = { rules: [], defaultMode: [], directories: [] }
  const seen = new Set<string>()
  for (const [scope, file] of files) {
    if (seen.has(file.toLowerCase())) continue
    seen.add(file.toLowerCase())
    let p: any
    try { p = JSON.parse(readFileSync(file, 'utf8'))?.permissions } catch { continue }
    if (!p || typeof p !== 'object') continue
    const f = file.replace(/\\/g, '/')
    for (const kind of ['allow', 'ask', 'deny'] as const) {
      for (const r of Array.isArray(p[kind]) ? p[kind] : []) if (typeof r === 'string') out.rules.push({ kind, rule: maskTrim(r, 300) ?? '', scope, file: f })
    }
    if (typeof p.defaultMode === 'string') out.defaultMode.push({ mode: p.defaultMode, scope, file: f })
    for (const d of Array.isArray(p.additionalDirectories) ? p.additionalDirectories : []) if (typeof d === 'string') out.directories.push({ path: d, scope, file: f })
  }
  return out
}

const cache = new Map<string, { at: number, value: Promise<ClaudeInventory> }>()
/** Kept a minute per folder (a probe takes a few seconds); `fresh` reads again. */
export function claudeInventory(cwdIn: unknown, fresh = false): Promise<ClaudeInventory> {
  const cwd = cwdIn ? folderArg(cwdIn) : homedir()
  const key = cwd.toLowerCase()
  const hit = cache.get(key)
  if (hit && !fresh && Date.now() - hit.at < 60_000) return hit.value
  const value = (async () => {
    const errors: string[] = []
    const [probe, plugins] = await Promise.all([
      probeInventory(cwd),
      pluginList(cwd).catch((e) => { errors.push(`Plugin list: ${maskTrim((e as Error).message, 200)}`); return [] }),
    ])
    const init = probe.init
    if (!init) errors.push('Claude Code did not answer, so skills, agents and MCP servers are missing. Is `claude` on the PATH?')
    const commands: any[] = Array.isArray(init?.commands) ? init.commands : []
    const own = ownFiles(cwd)
    return {
      cwd,
      asOf: Date.now(),
      version: init?.claude_code_version ?? null,
      plugins,
      // Built-in commands have no descriptionEnding; skills end in " (user)", " (project)", " (plugin-name)"…
      skills: commands.filter(c => typeof c?.name === 'string' && c.descriptionEnding).map((c) => {
        const desc = String(c.description ?? '')
        return { name: c.name, description: (desc.endsWith(c.descriptionEnding) ? desc.slice(0, -c.descriptionEnding.length) : desc).trim(), source: c.source ?? null, file: own.skills.get(c.name) ?? null }
      }).sort((a, b) => a.name.localeCompare(b.name)),
      agents: (Array.isArray(init?.agents) ? init.agents : []).filter((a: any) => typeof a?.name === 'string')
        .map((a: any) => ({ name: a.name, description: String(a.description ?? ''), model: a.model ?? null, file: own.agents.get(a.name) ?? null })),
      mcp: toMcpServers(probe.mcp),
      hooks: hooksIn(cwd),
      permissions: permissionsIn(cwd),
      outputStyles: Array.isArray(init?.available_output_styles) ? init.available_output_styles.map(String) : [],
      errors,
    }
  })()
  cache.set(key, { at: Date.now(), value })
  value.catch(() => cache.delete(key))
  return value
}
