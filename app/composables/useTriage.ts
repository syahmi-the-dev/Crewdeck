import type { Ref } from 'vue'
import type { SessionView } from '#shared/types'

// Not while typing (inputs, the reply box, New chat, the code panel's editor and tree), nor with a dialog,
// popover, menu or list open. Enter is left alone on a focused control so it still presses that control.
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-code-panel]'
const BLOCKERS = '[role="dialog"][data-state="open"], [role="alertdialog"], [role="menu"], [role="listbox"]'
const PRESSABLE = 'button, a[href], summary, [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="checkbox"], [role="option"], [role="menuitem"], [role="separator"]'

/**
 * Keyboard triage of the "Needs you" queue on the Live page: j/k move a highlight, Enter/o open the panel,
 * r opens it with the caret in the reply box, a/d approve once / deny, ? shows the keys, Esc clears the highlight.
 * The highlight follows the session id; when that session leaves the queue it moves to its nearest neighbour.
 */
export function useTriage(queue: Readonly<Ref<SessionView[]>>, enabled: Readonly<Ref<boolean>>) {
  const live = useLive()
  const now = useNow()
  const toast = useToast()
  const { open, current } = useInspector()
  const docked = useInspectorDocked()
  const highlight = ref<string | null>(null)
  const helpOpen = ref(false)
  /** Read out by a polite live region on the page. */
  const announce = ref('')

  let prev: string[] = []
  watch(queue, (q) => {
    const ids = q.map(s => s.id)
    const h = highlight.value
    if (h && !ids.includes(h)) {
      const i = prev.indexOf(h)
      const near = i < 0 ? undefined : [...prev.slice(i + 1), ...prev.slice(0, i).reverse()].find(id => ids.includes(id))
      highlight.value = near ?? ids[0] ?? null
    }
    prev = ids
  })

  const target = () => queue.value.find(s => s.id === highlight.value) ?? null

  function move(step: 1 | -1) {
    const list = queue.value
    if (!list.length) return
    const i = list.findIndex(s => s.id === highlight.value)
    const n = i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length
    const s = list[n]!
    highlight.value = s.id
    announce.value = `${tr('{n} of {total} needing you: {name}, {status}.', { n: n + 1, total: list.length, name: titleCase(s.projectName), status: sessionMeta(s).label })} ${s.title || s.currentTask || ''}`
    nextTick(() => document.querySelector(`[data-session-id="${CSS.escape(s.id)}"]`)?.scrollIntoView({ block: 'nearest' }))
  }

  // The slide-over puts the caret in the reply box when it opens; the docked pane (and a panel already open on
  // this session) doesn't, so look for the box until it renders. Sessions that take no replies have none.
  function reply(id: string) {
    open(id)
    let tries = 0
    const tick = () => {
      const box = document.getElementById('obs-reply')
      if (box && current.value === id) { if (document.activeElement !== box) box.focus({ preventScroll: true }); return }
      if (++tries < 20) setTimeout(tick, 100)
    }
    setTimeout(tick, 100)
  }

  // Same rule and call as ApprovalButtons.vue: only while the hook still waits (until, on the server's clock);
  // a question needs answers, and a request longer than its line must be read, so those open the panel. Approve is "once"
  // only. A request that has just taken another's place is not answered by a key meant for that one.
  const busy = new Set<number>()
  const firstSeen = new Map<number, number>()
  watch(queue, (q) => {
    const ids = q.flatMap(s => s.openApproval ? [s.openApproval.id] : [])
    for (const id of firstSeen.keys()) if (!ids.includes(id)) firstSeen.delete(id)
    for (const id of ids) if (!firstSeen.has(id)) firstSeen.set(id, Date.now())
  }, { immediate: true })
  async function decide(s: SessionView, behavior: 'allow' | 'deny') {
    const a = s.openApproval
    if (!a?.until || a.until - now.value - (live.value.serverOffset ?? 0) <= 0) {
      toast.add({ title: tr('Not sent'), description: tr('This request can only be answered in Claude Code.'), color: 'error', icon: 'i-lucide-circle-alert' })
      return
    }
    if (a.toolName === 'AskUserQuestion' || (behavior === 'allow' && !a.quick)) return open(s.id)
    if (busy.has(a.id) || Date.now() - (firstSeen.get(a.id) ?? 0) < 600) return
    busy.add(a.id)
    try {
      await $fetch(`/api/approvals/${a.id}/decide`, { method: 'POST', body: { behavior, seen: a.quick } })
      toast.add({ title: behavior === 'allow' ? tr('Approved') : tr('Denied'), description: tr('Sent to Claude Code.'), icon: behavior === 'allow' ? 'i-lucide-check' : 'i-lucide-ban', duration: 1800 })
    } catch (err: any) {
      toast.add({ title: tr('Not sent'), description: err?.data?.statusMessage ?? err?.statusMessage ?? tr('The request is no longer waiting. Answer it in Claude Code.'), color: 'error', icon: 'i-lucide-circle-alert' })
    } finally {
      busy.delete(a.id)
    }
  }

  function onKey(e: KeyboardEvent) {
    if (!enabled.value || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    const el = document.activeElement
    if (el?.closest(TYPING)) return
    if (e.key === '?' && helpOpen.value) { e.preventDefault(); helpOpen.value = false; return }
    if ((current.value && !docked.value) || document.querySelector(BLOCKERS)) return
    const s = target()
    switch (e.key) {
      case 'j': case 'k': move(e.key === 'j' ? 1 : -1); break
      case '?': helpOpen.value = true; break
      case 'Escape': if (!highlight.value) return; highlight.value = null; break
      case 'Enter': if (!s || (el && el !== document.body && el.closest(PRESSABLE))) return; open(s.id); break
      case 'o': if (!s) return; open(s.id); break
      case 'r': if (!s) return; reply(s.id); break
      case 'a': case 'd': if (!s || s.status !== 'needs_approval' || e.repeat) return; decide(s, e.key === 'a' ? 'allow' : 'deny'); break
      default: return
    }
    e.preventDefault()
  }
  onMounted(() => window.addEventListener('keydown', onKey))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

  return { highlight, helpOpen, announce }
}
