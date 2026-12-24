// Two holes in what Markdown.vue puts on the page as HTML (security audit, 2026-12-24).
import type { Token } from 'marked'

/** marked's `walkTokens`: after an inline <pre>, <code> or <kbd> tag marked takes the text that follows for already
 *  escaped and would put it on the page as it is, so `<pre> <img onerror=…>` would run. Always escape it. */
export function escapeAfterRawTag(t: Token) {
  if (t.type === 'text' && 'escaped' in t && t.escaped) t.escaped = false
}

/** A mermaid drawing without images from an address (its image nodes): loading one would tell that server something. */
export const localImages = (svg: string) => svg.replace(/<image\b[^>]*?(?:\/>|>(?:<\/image>)?)/gi, t => /\bhref="data:image\//i.test(t) ? t : '')
