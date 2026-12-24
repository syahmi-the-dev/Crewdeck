<script setup lang="ts">
// Renders Claude's Markdown (tables, lists, code) like the chat does. The text can quote web pages,
// so raw HTML is shown as text and links are limited to http(s)/mailto.
// A file name in `code` or a link to a file ("src/a.ts:12-30") opens it in the code panel (left), at those lines.
// ```mermaid blocks become diagrams (flowchart, sequence, gantt, pie, xychart bar/line, sankey, mindmap, …): the
// library loads only when one appears, runs offline, and its `strict` security level sanitises labels; outside images are
// taken out of the drawing (utils/markdownSafe.ts).
import { Marked } from 'marked'

const props = defineProps<{ text: string }>()
// Lucide copy / check, inline: icons inside v-html can't be <UIcon>.
const COPY_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>'
const WRAP_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 16-3 3 3 3"/><path d="M3 12h14.5a1 1 0 0 1 0 7H13"/><path d="M3 19h6"/><path d="M3 5h18"/></svg>'
const CHECK_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
const esc = escapeHtml
const md = new Marked({
  gfm: true,
  breaks: true,
  walkTokens: escapeAfterRawTag,
  renderer: {
    html: ({ text }) => esc(text),
    link({ href, tokens }) {
      const label = this.parser.parseInline(tokens)
      if (/^(https?:|mailto:)/i.test(href)) return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`
      return looksLikeFile(href) ? `<a href="#" class="obs-code-link" data-code-ref="${esc(href)}">${label}</a>` : label
    },
    // marked hands over the raw text here, so it is escaped.
    codespan: ({ text }) => looksLikeFile(text)
      ? `<code><a href="#" class="obs-code-link" data-code-ref="${esc(text)}" title="${esc(tr('Open in the code panel'))}">${esc(text)}</a></code>`
      : `<code>${esc(text)}</code>`,
    image: ({ text }) => esc(text),
    // A code block: a header with its language and a Copy button (handled in onClick), then the code.
    // A mermaid block keeps that until (and unless) it renders, so a half-streamed or broken diagram still reads.
    // JSON is laid out again (utils/jsonText.ts); a known language gets colours (utils/codeColors.ts).
    code({ text: written, lang }) {
      const given = (lang ?? '').trim().split(/\s+/)[0] ?? ''
      const json = /^(json[c5]?)?$/i.test(given) ? formatJson(written) : null
      const text = json ?? written
      const name = given || (json ? 'json' : '')
      // One line (a command, a path): just the code with a copy icon, like Claude Desktop.
      if (!text.includes('\n') && name.toLowerCase() !== 'mermaid') return `<div class="obs-codeblock obs-oneline"><pre><code>${codeHtml(text, name)}</code></pre><button type="button" class="obs-copy" aria-label="${esc(tr('Copy code'))}" title="${esc(tr('Copy'))}">${COPY_ICON}<span>${esc(tr('Copy'))}</span></button></div>`
      const block = `<div class="obs-codeblock"><div class="obs-codeblock-head"><span>${esc(name || tr('code'))}</span>`
        + `<span class="obs-codeblock-tools"><button type="button" class="obs-wrap" aria-pressed="false" title="${esc(tr('Wrap long lines'))}">${WRAP_ICON}<span>${esc(tr('Wrap'))}</span></button>`
        + `<button type="button" class="obs-copy" aria-label="${esc(tr('Copy code'))}">${COPY_ICON}<span>${esc(tr('Copy'))}</span></button></span></div>`
        + `<pre><code>${codeHtml(text, name)}</code></pre></div>`
      return name.toLowerCase() === 'mermaid' ? `<div class="obs-mermaid" data-src="${esc(text)}">${block}</div>` : block
    }
  }
})
const html = computed(() => md.parse(props.text, { async: false }) as string)

const root = useTemplateRef<HTMLElement>('root')
const codeRoot = inject<Ref<string | null> | null>('obs-code-root', null)
const codePanel = useCodePanel()
function onClick(e: MouseEvent) {
  const copy = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button.obs-copy')
  if (copy) return copyCode(copy)
  // Wrap: this block's long lines wrap instead of scrolling sideways (toggle).
  const wrap = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button.obs-wrap')
  if (wrap) {
    const on = wrap.closest('.obs-codeblock')?.classList.toggle('obs-wrapped') ?? false
    wrap.setAttribute('aria-pressed', String(on))
    return
  }
  const a = (e.target as Element | null)?.closest?.<HTMLElement>('a.obs-code-link')
  if (!a) return
  e.preventDefault()
  codePanel.open(a.dataset.codeRef ?? '', codeRoot?.value)
}
// Copies the block's text exactly as written (from the DOM, so entities are already decoded).
async function copyCode(btn: HTMLButtonElement) {
  const text = btn.closest('.obs-codeblock')?.querySelector('pre code')?.textContent ?? ''
  let ok = true
  try { await navigator.clipboard.writeText(text) } catch { ok = false }
  // eslint-disable-next-line no-unsanitized/property -- constant markup, escaped text
  btn.innerHTML = ok ? `${CHECK_ICON}<span>${esc(tr('Copied'))}</span>` : `<span>${esc(tr('Copy failed'))}</span>`
  setTimeout(() => {
    // eslint-disable-next-line no-unsanitized/property -- constant markup, escaped text
    if (btn.isConnected) btn.innerHTML = `${COPY_ICON}<span>${esc(tr('Copy'))}</span>`
  }, 1500)
}
const colorMode = useColorMode()
watch([html, () => colorMode.value, root], () => nextTick(drawDiagrams), { immediate: true, flush: 'post' })
async function drawDiagrams() {
  const blocks = [...(root.value?.querySelectorAll<HTMLElement>('.obs-mermaid') ?? [])]
  if (!blocks.length) return
  const dark = colorMode.value === 'dark'
  for (const el of blocks) {
    const svg = await renderMermaid(el.dataset.src ?? '', dark)
    if (svg && el.isConnected) {
      // eslint-disable-next-line no-unsanitized/property -- SVG from mermaid with securityLevel 'strict', outside images removed
      el.innerHTML = svg
      el.classList.add('obs-mermaid-ok')
    }
  }
}
</script>

<script lang="ts">
// Shared by every Markdown on the page: one mermaid instance, and each diagram drawn once per theme.
let mermaidLib: Promise<typeof import('mermaid').default> | null = null
let mermaidTheme: boolean | null = null
const svgCache = new Map<string, string | null>()
let seq = 0
async function renderMermaid(src: string, dark: boolean): Promise<string | null> {
  const key = `${dark ? 'd' : 'l'}:${src}`
  if (svgCache.has(key)) return svgCache.get(key)!
  mermaidLib ??= import('mermaid').then(m => m.default)
  const mermaid = await mermaidLib
  if (mermaidTheme !== dark) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'default', fontFamily: 'inherit' })
    mermaidTheme = dark
  }
  let svg: string | null = null
  try {
    // An unfinished block (still streaming) does not parse: leave it as code, try again when the text changes.
    if (await mermaid.parse(src, { suppressErrors: true })) svg = localImages((await mermaid.render(`obs-mmd-${++seq}`, src)).svg)
  } catch {
    svg = null
  }
  if (svgCache.size > 200) svgCache.delete(svgCache.keys().next().value!)
  svgCache.set(key, svg)
  return svg
}
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- escaped above: no raw HTML, safe links only -->
  <div ref="root" class="obs-md" @click="onClick" v-html="html" />
</template>

<style scoped>
.obs-md { font-size: 0.875rem; line-height: 1.6; overflow-wrap: anywhere; }
.obs-md :deep(> * + *) { margin-top: 0.6em; }
.obs-md :deep(strong) { font-weight: 600; color: var(--ui-text-highlighted); }
.obs-md :deep(h1), .obs-md :deep(h2), .obs-md :deep(h3), .obs-md :deep(h4) { font-weight: 600; color: var(--ui-text-highlighted); margin-top: 1em; }
.obs-md :deep(h1) { font-size: 1.125rem; }
.obs-md :deep(h2) { font-size: 1rem; }
.obs-md :deep(ul) { list-style: disc; padding-left: 1.25rem; }
.obs-md :deep(ol) { list-style: decimal; padding-left: 1.25rem; }
.obs-md :deep(li + li) { margin-top: 0.2em; }
.obs-md :deep(a) { color: var(--obs-accent-ink); text-decoration: underline; text-underline-offset: 2px; }
.obs-md :deep(a.obs-code-link) { color: inherit; text-decoration: underline dotted; text-decoration-color: var(--obs-accent); cursor: pointer; }
.obs-md :deep(a.obs-code-link:hover) { text-decoration-style: solid; }
.obs-md :deep(code) { font-family: var(--font-mono, ui-monospace, monospace); font-size: 0.8em; padding: 0.1em 0.35em; border-radius: 4px; background: var(--ui-bg-elevated); }
.obs-md :deep(.obs-codeblock) { border: 1px solid var(--ui-border); border-radius: 8px; overflow: hidden; background: var(--ui-bg-muted); }
.obs-md :deep(.obs-oneline) { display: flex; align-items: center; padding-right: 0.25rem; }
.obs-md :deep(.obs-oneline pre) { flex: 1; min-width: 0; padding-block: 0.45rem; }
.obs-md :deep(.obs-oneline .obs-copy svg + span) { display: none; }
.obs-md :deep(.obs-codeblock-head) { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.15rem 0.25rem 0.15rem 0.75rem; border-bottom: 1px solid var(--ui-border); background: var(--ui-bg-elevated); font-family: var(--font-mono, ui-monospace, monospace); font-size: 0.6875rem; color: var(--ui-text-muted); }
.obs-md :deep(.obs-codeblock-tools) { display: inline-flex; align-items: center; gap: 0.15rem; }
.obs-md :deep(.obs-wrap), .obs-md :deep(.obs-copy) { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.2rem 0.45rem; border-radius: 4px; font-family: var(--font-sans, inherit); font-size: 0.75rem; color: var(--ui-text-muted); cursor: pointer; }
.obs-md :deep(.obs-wrap[aria-pressed="true"]) { color: var(--ui-text-highlighted); background: var(--ui-bg-accented); }
.obs-md :deep(.obs-wrap:hover), .obs-md :deep(.obs-copy:hover) { color: var(--ui-text-highlighted); background: var(--ui-bg-accented); }
.obs-md :deep(.obs-wrap:focus-visible), .obs-md :deep(.obs-copy:focus-visible) { outline: 2px solid var(--obs-accent); outline-offset: 1px; }
.obs-md :deep(pre) { margin: 0; padding: 0.7rem 0.85rem; overflow-x: auto; overflow-wrap: normal; white-space: pre; line-height: 1.55; }
.obs-md :deep(.obs-wrapped pre) { white-space: pre-wrap; overflow-wrap: anywhere; }
.obs-md :deep(pre code) { padding: 0; background: none; border-radius: 0; font-size: 0.75rem; color: var(--ui-text-highlighted); }
.obs-md :deep(blockquote) { border-left: 3px solid var(--ui-border-accented); padding-left: 0.75rem; color: var(--ui-text-muted); }
.obs-md :deep(table) { border-collapse: collapse; width: 100%; font-size: 0.8125rem; display: block; overflow-x: auto; }
.obs-md :deep(th), .obs-md :deep(td) { border: 1px solid var(--ui-border); padding: 0.35rem 0.6rem; text-align: left; vertical-align: top; }
.obs-md :deep(th) { font-weight: 600; color: var(--ui-text-highlighted); background: var(--ui-bg-elevated); }
.obs-md :deep(hr) { border-color: var(--ui-border); }
.obs-md :deep(.obs-mermaid-ok) { padding: 0.75rem; border: 1px solid var(--ui-border); border-radius: 4px; overflow-x: auto; text-align: center; }
.obs-md :deep(.obs-mermaid-ok svg) { max-width: 100%; height: auto; display: inline-block; }
</style>
