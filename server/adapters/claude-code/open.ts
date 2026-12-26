// Claude Code's own list of open sessions (`claude agents --json`, its output for scripts).
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { OpenSession } from '../types'
import { claudeCode } from '.'

/** `json`: what the command printed; `claudeDir`: the configuration folder it ran for, which holds the transcripts. */
export function readOpenSessions(claudeDir: string, json: string): OpenSession[] {
  const list = JSON.parse(json)
  if (!Array.isArray(list)) return []
  const projects = join(claudeDir, 'projects')
  const folders = existsSync(projects) ? readdirSync(projects) : []
  return list
    // No pid: a background session that is not running now. The id becomes part of a path.
    .filter(s => s?.pid && typeof s.sessionId === 'string' && /^[\w-]+$/.test(s.sessionId) && typeof s.cwd === 'string')
    .map((s) => {
      const startedAt = Number(s.startedAt) || Date.now()
      // By id, not by the folder's name: a session keeps its first folder's when it moves to another.
      const transcript = folders.map(f => join(projects, f, `${s.sessionId}.jsonl`)).find(f => existsSync(f)) ?? null
      return {
        runtime: claudeCode.id,
        sessionId: s.sessionId,
        cwd: s.cwd,
        working: s.status === 'busy',
        startedAt,
        // The list has no time of the last activity; the transcript is written at every step.
        lastActivityAt: transcript ? Math.max(startedAt, Math.round(statSync(transcript).mtimeMs)) : startedAt,
        transcriptPath: transcript
      }
    })
}
