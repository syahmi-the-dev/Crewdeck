// Content Security Policy of the dashboard's page: only its own scripts run (its few inline ones by their hash, so an
// `onerror=` that slipped through the Markdown renderer does nothing), and nothing is loaded from or sent to another
// address. Every other response gets `frame-ancestors 'self'` (nuxt.config.ts); previews bring their own sandbox.
import { createHash } from 'node:crypto'

const INLINE = /<script\b((?:"[^"]*"|[^>"])*)>([\s\S]*?)<\/script\b[^>]*>/gi

export function pageCsp(html: string): string {
  const hashes = new Set<string>()
  for (const [, attrs, code] of html.matchAll(INLINE)) {
    if (!/\bsrc=/.test(attrs!) && code) hashes.add(`'sha256-${createHash('sha256').update(code).digest('base64')}'`)
  }
  return [
    // wasm: the 3D viewer's decoders. blob: workers: the same viewer.
    `script-src 'self' 'wasm-unsafe-eval' ${[...hashes].join(' ')}`, "worker-src 'self' blob:",
    "img-src 'self' data: blob:", "media-src 'self' data: blob:", "font-src 'self' data:", "style-src 'self' 'unsafe-inline'",
    "connect-src 'self' data: blob:", "frame-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'",
  ].join('; ')
}

export default defineNitroPlugin((nitro) => {
  if (import.meta.dev) return // Vite's own client needs more
  nitro.hooks.hook('render:response', (res) => {
    if (typeof res.body === 'string') res.headers = { ...res.headers, 'content-security-policy': pageCsp(res.body) }
  })
})
