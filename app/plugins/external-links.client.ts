// Web links open in the owner's default browser (their signed-in Edge), not in the dashboard window: that window runs
// on its own Edge profile (scripts/desk.mjs), where Atlassian, GitHub and the rest ask to sign in again.
// One capture listener covers every link (Claude's text, approvals, Remote Control, …); same-origin links and the code
// panel's file links are left alone. If the server can't open it, the browser opens it as before.
export default defineNuxtPlugin(() => {
  const open = (e: MouseEvent) => {
    if (e.defaultPrevented || (e.type === 'click' && e.button !== 0) || (e.type === 'auxclick' && e.button !== 1)) return
    const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]')
    if (!a || a.classList.contains('obs-code-link') || a.hasAttribute('download')) return
    let url: URL
    try { url = new URL(a.href, location.href) } catch { return }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin === location.origin) return
    e.preventDefault()
    $fetch('/api/open-url', { method: 'POST', body: { url: url.href } })
      .catch(() => window.open(url.href, '_blank', 'noopener,noreferrer'))
  }
  document.addEventListener('click', open, true)
  document.addEventListener('auxclick', open, true)
})
