// Masks secrets before anything is stored. Runs on every string the hooks send us.

const MASK = '•••• (masked)'

const PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, MASK],
  [/\bsk-ant-[A-Za-z0-9_-]{10,}/g, MASK],
  [/\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g, MASK],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, MASK],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, MASK],
  [/\bglpat-[A-Za-z0-9_-]{20,}/g, MASK],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, MASK],
  [/\bAKIA[0-9A-Z]{16}\b/g, MASK],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, MASK],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, MASK],
  // user:password@host in URLs and connection strings
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)([^@\s]+)(@)/gi, `$1${MASK}$3`],
  // KEY=value / "token": "value" style secrets
  [/((?:api[_-]?key|secret|token|passw(?:or)?d|pwd|auth[_-]?token|access[_-]?key|private[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["']?)([^\s"',;]{6,})/gi, `$1${MASK}`],
  // Authorization: Bearer xyz
  [/(bearer\s+)([A-Za-z0-9._~+/=-]{12,})/gi, `$1${MASK}`]
]

export function maskString(input: string): string {
  let out = input
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep)
  return out
}

export function trim(input: string | null | undefined, max: number): string | null {
  if (input == null) return null
  const s = String(input)
  return s.length > max ? `${s.slice(0, max)}… [+${s.length - max} chars]` : s
}

export function maskTrim(input: unknown, max: number): string | null {
  if (input == null) return null
  return trim(maskString(typeof input === 'string' ? input : JSON.stringify(input)), max)
}

// Keys that carry file contents: tool inputs (snake_case) and tool results (camelCase, e.g. Edit's
// tool_response.originalFile = the whole file before the edit).
const FILE_KEYS = new Set(['content', 'old_string', 'new_string', 'new_source', 'originalFile', 'oldString', 'newString'])

/** Deep-mask an object, trimming long strings. File contents are replaced by their size. */
export function maskDeep(value: unknown, maxString = 400, depth = 0): unknown {
  if (depth > 6) return '[…]'
  if (typeof value === 'string') return trim(maskString(value), maxString)
  if (Array.isArray(value)) return value.slice(0, 50).map(v => maskDeep(v, maxString, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FILE_KEYS.has(k) && typeof v === 'string') {
        out[k] = `[${v.split('\n').length} lines, ${v.length} chars]`
      } else if (k === 'structuredPatch' && Array.isArray(v)) {
        out[k] = `[${v.length} diff hunk${v.length === 1 ? '' : 's'}]`
      } else {
        out[k] = maskDeep(v, maxString, depth + 1)
      }
    }
    return out
  }
  return value
}
