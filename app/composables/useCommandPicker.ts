import type { CommandInfo } from '#shared/types'

/** "/" in a message box lists commands and skills (`load` fetches them once, on first use). At the start of the
 *  message it lists everything; after a space anywhere else only skills, since Claude Code runs a built-in command
 *  only when the message starts with it. The word being typed is the one at the caret (`box` = the textarea).
 *  Arrow keys move, Tab or Enter picks, Escape closes. Used by the session panel's reply box and New Chat. */
export function useCommandPicker(text: Ref<string>, load: () => Promise<CommandInfo[]>, box?: () => HTMLTextAreaElement | null | undefined) {
  const list = ref<CommandInfo[] | null>(null)
  const loading = ref(false)
  const index = ref(0)
  const closed = ref(false)
  const caret = ref<number | null>(null)

  const sync = () => {
    const el = box?.()
    // Kept while the box is blurred (a click in the list), so the pick still lands on the right word.
    if (el && document.activeElement === el) caret.value = el.selectionStart
  }
  watch(text, () => nextTick(sync), { flush: 'post' })
  if (import.meta.client) {
    document.addEventListener('selectionchange', sync)
    onScopeDispose(() => document.removeEventListener('selectionchange', sync))
  }

  // The "/word" ending at the caret: where it starts, what follows the slash, and whether it opens the message.
  const word = computed(() => {
    const end = Math.min(caret.value ?? text.value.length, text.value.length)
    const m = /(^|\s)\/([^\s/]*)$/.exec(text.value.slice(0, end))
    if (!m) return null
    const start = end - m[2]!.length - 1
    return { start, end, q: m[2]!, first: !text.value.slice(0, start).trim() }
  })
  const query = computed(() => word.value?.q)

  watch(query, (q) => {
    index.value = 0
    if (q === undefined) closed.value = false
    else if (!list.value && !loading.value) {
      loading.value = true
      load().then((r) => { list.value = r }).catch(() => { list.value = [] }).finally(() => { loading.value = false })
    }
  })

  // Commands first, then skills; inside each, names that start with what was typed first.
  const matches = computed(() => {
    const q = query.value?.toLowerCase()
    if (q === undefined || closed.value || !list.value) return []
    const rank = (c: CommandInfo) => (c.kind === 'skill' ? 2 : 0) + (c.name.toLowerCase().startsWith(q) ? 0 : 1)
    return list.value.filter(c => (word.value!.first || c.kind === 'skill')
      && (c.name.toLowerCase().includes(q) || (q.length > 2 && c.description.toLowerCase().includes(q))))
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
  })
  const open = computed(() => query.value !== undefined && !closed.value && (loading.value || !!list.value))

  function setCaret(at: number) {
    nextTick(() => {
      const el = box?.()
      if (!el) return
      el.focus()
      el.setSelectionRange(at, at)
      sync()
    })
  }
  function pick(name: string) {
    const w = word.value
    if (!w) {
      text.value = `/${name} `
      return setCaret(text.value.length)
    }
    const rest = text.value.slice(w.end)
    const insert = `/${name}${/^\s/.test(rest) ? '' : ' '}`
    text.value = text.value.slice(0, w.start) + insert + rest
    setCaret(w.start + insert.length + (/^\s/.test(rest) ? 1 : 0))
  }
  /** The "/" button: starts a "/" at the caret (after a space), or at the start of an empty box. */
  function show() {
    closed.value = false
    if (word.value) return
    const el = box?.()
    const at = el ? el.selectionStart : text.value.length
    const before = text.value.slice(0, at)
    const insert = `${before && !/\s$/.test(before) ? ' ' : ''}/`
    text.value = before + insert + text.value.slice(at)
    setCaret(at + insert.length)
  }
  /** For the box's keydown. Returns true when the picker used the key. */
  function onKey(e: KeyboardEvent): boolean {
    const n = matches.value.length
    if (!n || e.isComposing) return false
    // Enter on a command typed in full at the start sends it, as in Claude Code.
    if (e.key === 'Enter' && word.value?.first && matches.value[index.value]!.name === query.value) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') index.value = (index.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
    else if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) pick(matches.value[index.value]!.name)
    else if (e.key === 'Escape') closed.value = true
    else return false
    e.preventDefault()
    return true
  }
  return { list, loading, matches, index, query, open, pick, show, onKey, reset: () => { list.value = null } }
}
