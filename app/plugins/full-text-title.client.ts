// Hovering any clipped text (Tailwind `truncate` / `line-clamp-*`) shows the full text as a
// native tooltip. One listener covers every page; an explicit `title` in a template wins.
export default defineNuxtPlugin(() => {
  document.addEventListener('mouseover', (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>('.truncate, [class*="line-clamp-"]')
    if (!el || (el.title && !el.dataset.fullText)) return
    // Re-checked on every hover: live updates change the text after the title was set.
    const clipped = el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight
    el.title = clipped ? el.textContent?.trim() ?? '' : ''
    el.dataset.fullText = '1'
  })
})
