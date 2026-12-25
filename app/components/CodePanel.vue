<script setup lang="ts">
// The code panel (left side): opens a file Claude mentioned or changed, with syntax colours, the mentioned lines
// highlighted and the rest dimmed, a folder tree from the session's working folder, and editing with Ctrl+S.
// Raw contents, like an IDE (the owner's choice); saving is refused when the file changed on disk meanwhile.
import type { CodeEditor, EditorKeys } from '~/lib/codemirror'
import type { GitPick } from './CodeGit.vue'
import { previewKind } from '#shared/types'
import type { PaletteItem } from './CodePalette.vue'

const codePanel = useCodePanel()
const { state, close } = codePanel
const colorMode = useColorMode()
const toast = useToast()

interface Loaded { path: string, hash: string, eol: 'lf' | 'crlf', bom: boolean, binary?: boolean }
const file = ref<Loaded | null>(null)
const dirty = ref(false)
const error = ref('')
const loading = ref(false)
const saving = ref(false)
const banner = ref<'changed' | 'conflict' | 'gone' | null>(null)
const dim = ref(true)
const range = ref<{ from: number | null, to: number | null }>({ from: null, to: null })
const showTree = ref(true)
// Left rail: Code (folder tree, editing) or Git (commits and their changes, read-only).
const mode = ref<'code' | 'git' | 'search'>('code')
const diff = ref<GitPick | null>(null)
// Markdown, HTML and SVG open rendered; "Show code" switches to the editor. Each newly opened one starts rendered again.
// Images, video, PDF and 3D models are only shown rendered (no editor). HTML, SVG and the rest come from /preview (sandboxed).
const kind = computed(() => file.value ? previewKind(file.value.path) : null)
const isMd = computed(() => kind.value === 'md')
const canRender = computed(() => !!kind.value && kind.value !== 'office' && kind.value !== 'scene')
const showCode = ref(false)
const mdText = ref('')
const previewSrc = ref('')
const previewRev = ref(0)
const rendered = computed(() => !!file.value && !diff.value && canRender.value && (file.value.binary || !showCode.value))
function toggleMd() {
  if (!showCode.value) { showCode.value = true; return }
  mdText.value = editor?.text() ?? mdText.value // edits made in the code view show in the preview
  showCode.value = false
}
async function previewFor(path: string) {
  try {
    previewSrc.value = (await $fetch<{ url: string }>('/api/preview/url', { query: { path, root: root.value || undefined } })).url
  } catch { previewSrc.value = '' }
  previewRev.value++
}
const BINARY = new Set(['image', 'video', 'pdf', 'model'])
// Links in a rendered file are relative to that file's folder, not the session's.
function onMdClick(e: MouseEvent) {
  const a = (e.target as Element | null)?.closest?.<HTMLElement>('a.obs-code-link')
  if (!a || !file.value) return
  e.preventDefault()
  e.stopPropagation()
  const ref = (a.dataset.codeRef ?? '').replace(/#(?!L\d).*$/, '')
  const dir = norm(file.value.path).replace(/\/[^/]*$/, '')
  if (ref) codePanel.open(/^[a-zA-Z]:|^\//.test(ref) ? ref : absolutePath(ref, dir))
}
const host = useTemplateRef<HTMLElement>('host')
let editor: CodeEditor | null = null
let ignoreChange = false

const norm = (p: string) => p.replace(/\\/g, '/')
const root = computed(() => norm(state.value.root || (file.value ? file.value.path.replace(/[\\/][^\\/]*$/, '') : '')))
const shownPath = computed(() => {
  if (!file.value) return ''
  const p = norm(file.value.path)
  const r = root.value.replace(/\/+$/, '')
  return r && p.toLowerCase().startsWith(`${r.toLowerCase()}/`) ? p.slice(r.length + 1) : p
})
const fileName = computed(() => file.value?.path.split(/[\\/]/).pop() ?? '')

async function ensureEditor() {
  if (editor || !host.value) return editor
  const { createEditor } = await import('~/lib/codemirror')
  if (editor || !host.value) return editor
  editor = createEditor(host.value, {
    dark: colorMode.value === 'dark',
    keys: cmKeys.value,
    onChange: () => { if (!ignoreChange) dirty.value = true },
    onSave: () => save(),
    onEscape: () => { if (!range.value.from) return false; clearRange(); return true }
  })
  return editor
}

const discardOk = () => !dirty.value || window.confirm(tr('Discard your unsaved changes to {name}?', { name: fileName.value }))

// Loads a file into the editor (or the preview) and returns its path, or null when it didn't open (or a newer load
// started). `keep`: a tab's state to restore: its unsaved text, code view and scroll position.
let loadSeq = 0
async function load(path: string, lines: { from: number | null, to: number | null }, keep?: { draft?: Draft, code?: boolean, top?: number }): Promise<string | null> {
  const mine = ++loadSeq
  loading.value = true
  error.value = ''
  try {
    const k = previewKind(path)
    if (k && BINARY.has(k)) {
      // Shown rendered only: nothing to read as text.
      file.value = { path, hash: '', eol: 'lf', bom: false, binary: true }
      diff.value = null
      dirty.value = false
      banner.value = null
      range.value = { from: null, to: null }
      await previewFor(path)
      return path
    }
    const d = keep?.draft
    const f = d ? { path, content: d.text, hash: d.hash, eol: d.eol, bom: d.bom } : await $fetch<{ path: string, content: string, hash: string, eol: 'lf' | 'crlf', bom: boolean }>('/api/code/file', { query: { path } })
    if (mine !== loadSeq) return null
    const ed = await ensureEditor()
    if (!ed || mine !== loadSeq) return null
    ignoreChange = true
    await ed.load(f.content, f.path.split(/[\\/]/).pop() ?? '')
    ignoreChange = false
    const newFile = !file.value || norm(file.value.path).toLowerCase() !== norm(f.path).toLowerCase()
    mdText.value = f.content
    if (keep?.code !== undefined && !lines.from) showCode.value = keep.code
    else if (newFile || lines.from) showCode.value = !!lines.from // asked for lines: show them in the code view
    file.value = { path: f.path, hash: f.hash, eol: f.eol, bom: f.bom }
    diff.value = null
    ed.markDiff(null)
    dirty.value = !!d
    banner.value = null
    range.value = lines
    applyRange()
    if (keep?.top) requestAnimationFrame(() => { if (editor && mine === loadSeq) editor.view.scrollDOM.scrollTop = keep.top! })
    if (canRender.value && !isMd.value) await previewFor(f.path)
    return f.path
  } catch (e: any) {
    ignoreChange = false
    if (mine !== loadSeq) return null
    const msg = errorText(e, tr('Could not open this file'))
    // A file is already open: keep it (and any edits), say why the other one didn't open.
    if (file.value || diff.value) toast.add({ title: tr('Not opened: {name}', { name: path.split(/[\\/]/).pop() }), description: msg, color: 'warning', icon: 'i-lucide-triangle-alert' })
    else error.value = `${msg} · ${path}`
    return null
  } finally {
    if (mine === loadSeq) loading.value = false
  }
}
// Back to the plain file: no highlighted lines, nothing dimmed.
function clearRange() {
  range.value = { from: null, to: null }
  applyRange()
}
function applyRange() {
  editor?.focusLines(range.value.from, range.value.to)
  editor?.setDim(dim.value && !!range.value.from)
}

// A new request from the chat (or the tree): open that file at those lines. Same file: only move the highlight.
async function openTarget() {
  let t = state.value.target
  if (!t) return
  await nextTick()
  if (t.ref) {
    const asked = state.value.seq
    const found = await $fetch<{ path: string } | null>('/api/code/find', { query: { root: state.value.root, ref: t.ref } }).catch(() => null)
    if (asked !== state.value.seq) return // another file was asked for meanwhile
    if (found) t = { ...t, path: found.path }
  }
  const same = file.value && norm(file.value.path).toLowerCase() === norm(t.path).toLowerCase()
  if (same) {
    if (t.from) showCode.value = true
    range.value = { from: t.from, to: t.to }
    if (!t.from) dim.value = true
    applyRange()
    return
  }
  dim.value = true
  await openPath(t.path, { from: t.from, to: t.to })
}
function openFromTree(path: string) {
  if (file.value && norm(file.value.path).toLowerCase() === norm(path).toLowerCase()) return
  openPath(path, { from: null, to: null })
}

// Tabs (like VS Code): one per opened file, plus one "Changes" tab reused by the git view. Switching keeps a tab's
// unsaved text (not its undo history), line range, code/preview choice and scroll; only closing a tab with unsaved
// edits asks. Per root folder (the session's), kept in this browser (paths and positions; unsaved text only in memory).
interface Draft { text: string, hash: string, eol: 'lf' | 'crlf', bom: boolean }
interface Tab { key: string, path: string, from: number | null, to: number | null, top: number, code?: boolean, draft?: Draft, diff?: GitPick, used: number }
const DIFF_TAB = '\u0000changes'
const MAX_TABS = 12
const tabs = ref<Tab[]>([])
const activeKey = ref<string | null>(null)
const keyOf = (p: string) => norm(p).toLowerCase()
const activeTab = () => tabs.value.find(t => t.key === activeKey.value)
/** The open tab's state into its tab, before something else is shown. */
function stash() {
  const t = activeTab()
  if (!t) return
  t.top = editor?.view.scrollDOM.scrollTop ?? 0
  if (t.diff || !file.value || keyOf(file.value.path) !== t.key) return
  t.from = range.value.from
  t.to = range.value.to
  t.code = showCode.value
  t.draft = dirty.value && editor && !file.value.binary ? { text: editor.text(), hash: file.value.hash, eol: file.value.eol, bom: file.value.bom } : undefined
}
const tabDirty = (t: Tab) => (t.key === activeKey.value ? dirty.value : !!t.draft)
const dirtyPaths = computed(() => tabs.value.filter(t => !t.diff && tabDirty(t)).map(t => t.key))
function addTab(t: Omit<Tab, 'used'>) {
  const at = tabs.value.findIndex(x => x.key === activeKey.value)
  const list = [...tabs.value]
  list.splice(at < 0 ? list.length : at + 1, 0, { ...t, used: Date.now() })
  // Over the limit: the least recently used tab without unsaved edits closes.
  while (list.length > MAX_TABS) {
    const old = list.filter(x => x.key !== t.key && !tabDirty(x)).sort((a, b) => a.used - b.used)[0]
    if (!old) break
    list.splice(list.indexOf(old), 1)
  }
  tabs.value = list
  activeKey.value = t.key
}
async function openPath(path: string, lines: { from: number | null, to: number | null }) {
  const had = tabs.value.find(t => t.key === keyOf(path))
  if (had) return activate(had, lines.from ? lines : undefined)
  stash()
  const at = await load(path, lines)
  if (!at) return
  const key = keyOf(at)
  const again = tabs.value.find(t => t.key === key) // "a/./b" and "a/b": the same file
  if (again) { again.used = Date.now(); activeKey.value = key; return }
  addTab({ key, path: at, from: lines.from, to: lines.to, top: 0 })
}
/** Show a tab: its file again (its unsaved text if any), at its lines and scroll; `lines` asks for other lines. */
async function activate(t: Tab, lines?: { from: number | null, to: number | null }) {
  if (t.key === activeKey.value && (file.value || diff.value)) {
    if (lines) { showCode.value = true; range.value = lines; applyRange() }
    return
  }
  stash()
  t.used = Date.now()
  if (t.diff) { await openDiff(t.diff, t.top); return }
  const seqAt = loadSeq + 1
  const at = await load(t.path, lines ?? { from: t.from, to: t.to }, lines ? { draft: t.draft } : { draft: t.draft, code: t.code, top: t.top })
  if (at) { activeKey.value = t.key; t.draft = undefined; return }
  // Gone or unreadable: the tab goes (load said why). Not when another tab was clicked meanwhile.
  if (loadSeq === seqAt) tabs.value = tabs.value.filter(x => x !== t)
}
const closeTab = (t: Tab) => closeTabs([t])
/** Closes these tabs, asking once when some have unsaved edits. When the one shown goes, `show` or its neighbour comes. */
function closeTabs(list: Tab[], show?: Tab) {
  const gone = new Set(list.map(t => t.key))
  const unsaved = list.filter(tabDirty)
  const name = unsaved[0]?.path.split(/[\\/]/).pop() ?? ''
  if (unsaved.length && !window.confirm(unsaved.length === 1 ? tr('Discard your unsaved changes to {name}?', { name }) : tr('Discard your unsaved changes to {n} files?', { n: unsaved.length }))) return
  const i = tabs.value.findIndex(t => t.key === activeKey.value)
  const stays = (t: Tab) => !gone.has(t.key)
  const next = show ?? tabs.value.slice(i + 1).find(stays) ?? tabs.value.slice(0, Math.max(i, 0)).findLast(stays)
  tabs.value = tabs.value.filter(stays)
  if (!activeKey.value || !gone.has(activeKey.value)) return
  activeKey.value = null
  dirty.value = false
  if (next) { activate(next); return }
  clearShown()
}
// Right-click on a tab (on the empty strip: only Close all).
const menuTab = shallowRef<Tab | null>(null)
const tabMenu = computed(() => {
  const all = { label: tr('Close all'), disabled: !tabs.value.length, onSelect: () => closeTabs(tabs.value) }
  const t = tabs.value.find(x => x.key === menuTab.value?.key)
  if (!t) return [[all]]
  const at = t.diff?.abs ?? t.path
  const path = /^[a-z]:\//i.test(at) ? at.replace(/\//g, '\\') : at // as Windows writes it
  const base = norm(state.value.root).replace(/\/+$/, '') + '/'
  const inside = base.length > 1 && norm(path).toLowerCase().startsWith(base.toLowerCase())
  const i = tabs.value.indexOf(t)
  const right = tabs.value.slice(i + 1)
  const others = tabs.value.filter(x => x !== t)
  return [
    [
      { label: tr('Copy path'), icon: 'i-lucide-copy', onSelect: () => copyText(path, tr('Path copied')) },
      ...(inside ? [{ label: tr('Copy relative path'), icon: 'i-lucide-copy', onSelect: () => copyText(norm(path).slice(base.length), tr('Path copied')) }] : []),
      { label: tr('Show in {app}', { app: fileManager }), icon: 'i-lucide-folder-open', onSelect: () => reveal(path) }
    ],
    [
      { label: tr('Close'), onSelect: () => closeTab(t) },
      { label: tr('Close others'), disabled: !others.length, onSelect: () => closeTabs(others, t) },
      { label: tr('Close to the right'), disabled: !right.length, onSelect: () => closeTabs(right, t) },
      all
    ]
  ]
})
async function reveal(path: string) {
  try { await $fetch('/api/gallery/open', { method: 'POST', body: { path, reveal: true } }) } catch (e: any) {
    toast.add({ title: tr('Not shown in {app}', { app: fileManager }), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}
/** Nothing open (the last tab closed, or another folder with no tabs). */
function clearShown() {
  loadSeq++
  diffSeq++
  loading.value = false
  pendingDiff.value = null
  file.value = null
  diff.value = null
  dirty.value = false
  banner.value = null
  error.value = ''
  range.value = { from: null, to: null }
  editor?.markDiff(null)
}
function stepTab(dir: 1 | -1) {
  const n = tabs.value.length
  if (n < 2) return
  const i = tabs.value.findIndex(t => t.key === activeKey.value)
  activate(tabs.value[((i < 0 ? 0 : i + dir) % n + n) % n]!)
}
// Same file name in two tabs: the folder is shown too.
function tabLabel(t: Tab): { name: string, dir: string } {
  const name = t.diff ? (t.diff.path.split('/').pop() ?? '') : (t.path.split(/[\\/]/).pop() ?? '')
  const twin = !t.diff && tabs.value.some(x => x !== t && !x.diff && x.path.split(/[\\/]/).pop()?.toLowerCase() === name.toLowerCase())
  return { name, dir: twin ? (norm(t.path).split('/').slice(-2, -1)[0] ?? '') : '' }
}

// Tabs by root folder: in memory (with unsaved text) and in localStorage (paths and positions, up to 30 folders).
const TABS_KEY = 'obs-code-tabs'
const tabRoot = computed(() => norm(state.value.root).replace(/\/+$/, '').toLowerCase())
const byRoot = new Map<string, { tabs: Tab[], active: string | null }>()
function storedTabs(): Record<string, { tabs: { path: string, from: number | null, to: number | null, top: number }[], active: string | null, at: number }> {
  try { return JSON.parse(localStorage.getItem(TABS_KEY) || '{}') } catch { return {} }
}
function persist(rootKey = tabRoot.value) {
  byRoot.set(rootKey, { tabs: tabs.value, active: activeKey.value })
  if (!rootKey) return
  const all = storedTabs()
  const live = tabs.value.filter(t => !t.diff)
  if (!live.length) delete all[rootKey]
  else {
    const top = editor?.view.scrollDOM.scrollTop ?? 0
    all[rootKey] = {
      tabs: live.map(t => ({ path: t.path, from: t.from, to: t.to, top: t.key === activeKey.value && file.value ? top : t.top })),
      active: activeKey.value === DIFF_TAB ? null : activeKey.value,
      at: Date.now()
    }
  }
  const keys = Object.keys(all).sort((a, b) => all[b]!.at - all[a]!.at)
  for (const k of keys.slice(30)) delete all[k]
  localStorage.setItem(TABS_KEY, JSON.stringify(all))
}
function tabsFor(rootKey: string) {
  const mem = byRoot.get(rootKey)
  if (mem) return mem
  const s = rootKey ? storedTabs()[rootKey] : undefined
  const list: Tab[] = (s?.tabs ?? []).map((t, i) => ({ key: keyOf(t.path), path: t.path, from: t.from, to: t.to, top: t.top || 0, used: i }))
  return { tabs: list, active: s?.active && list.some(t => t.key === s.active) ? s.active : (list[0]?.key ?? null) }
}
function swapRoot(to: string, from: string) {
  stash()
  persist(from)
  const next = tabsFor(to)
  tabs.value = next.tabs
  activeKey.value = null
  clearShown()
  return next.active
}
async function showActive(key: string | null) {
  const t = tabs.value.find(x => x.key === key) ?? tabs.value[0]
  if (t && state.value.open) await activate(t)
}
watch([tabs, activeKey], () => persist(), { deep: true })
// A request from the chat, the tree, search… (seq), or another root folder (the active session changed): the folder's
// tabs come in first, then the request opens (or the folder's last tab).
watch([() => state.value.seq, tabRoot], async ([s, r], [ps, pr]) => {
  let showKey: string | null | undefined
  if (r !== pr) showKey = swapRoot(r, pr)
  if (s !== ps) await openTarget()
  else if (showKey !== undefined) await showActive(showKey)
})
// Opened again with nothing shown (e.g. after a page load): the folder's active tab.
watch(() => state.value.open, (open) => {
  if (open && !file.value && !diff.value && !loading.value && tabs.value.length) showActive(activeKey.value)
})
function onPageHide() { stash(); persist() }
// The active tab scrolled into view in a long strip.
watch(activeKey, () => nextTick(() => document.querySelector('[data-code-panel]')?.querySelector('.obs-code-tabs [aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })))

// Git: one file's combined changes over the selected commits, read-only, added lines green and removed lines red.
// The clicked file is marked at once (`pendingDiff`); with fast clicks only the newest one is shown.
const pendingDiff = ref<GitPick | null>(null)
let diffSeq = 0
async function openDiff(p: GitPick, top = 0) {
  if (activeKey.value !== DIFF_TAB) stash()
  loadSeq++ // a file still loading must not replace the diff
  const mine = ++diffSeq
  pendingDiff.value = p
  loading.value = true
  try {
    const d = await $fetch<{ binary: boolean, text: string, kinds: ('add' | 'del' | null)[] }>('/api/git/diff', { query: { root: p.root, from: p.from, to: p.to, path: p.path, oldPath: p.oldPath ?? undefined } })
    if (mine !== diffSeq) return
    if (d.binary) {
      toast.add({ title: tr('{name} is a binary file', { name: p.path.split('/').pop() }), description: tr('Its changes cannot be shown.'), icon: 'i-lucide-info' })
      return
    }
    const ed = await ensureEditor()
    if (!ed) return
    ignoreChange = true
    await ed.load(d.text, p.path.split('/').pop() ?? '', true, d.kinds)
    ignoreChange = false
    file.value = null
    dirty.value = false
    banner.value = null
    range.value = { from: null, to: null }
    applyRange()
    ed.markDiff(d.kinds)
    if (top) requestAnimationFrame(() => { if (editor && mine === diffSeq) editor.view.scrollDOM.scrollTop = top })
    diff.value = p
    const had = tabs.value.find(t => t.key === DIFF_TAB)
    if (had) { had.diff = p; had.path = p.abs; had.used = Date.now(); activeKey.value = DIFF_TAB }
    else addTab({ key: DIFF_TAB, path: p.abs, diff: p, from: null, to: null, top: 0 })
  } catch (e: any) {
    ignoreChange = false
    if (mine === diffSeq) toast.add({ title: tr('Changes not shown'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  } finally {
    if (mine === diffSeq) { loading.value = false; pendingDiff.value = null }
  }
}
function railClick(m: 'code' | 'git' | 'search') {
  if (mode.value === m) showTree.value = !showTree.value
  else { mode.value = m; showTree.value = true }
}
watch(mode, m => localStorage.setItem('obs-code-mode', m))

async function save(force = false) {
  if (!file.value || !editor || saving.value) return
  saving.value = true
  try {
    const r = await $fetch<{ hash: string }>('/api/code/file', {
      method: 'PUT',
      body: { path: file.value.path, content: editor.text(), hash: file.value.hash, eol: file.value.eol, bom: file.value.bom, force }
    })
    file.value.hash = r.hash
    previewRev.value++
    dirty.value = false
    banner.value = null
    toast.add({ title: tr('Saved {name}', { name: fileName.value }), icon: 'i-lucide-check', duration: 1800 })
  } catch (e: any) {
    if (e?.statusCode === 409 || e?.response?.status === 409) banner.value = 'conflict'
    else toast.add({ title: tr('Not saved'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  } finally {
    saving.value = false
  }
}
function reload() {
  if (!file.value || !discardOk()) return
  const keep = { ...range.value }
  dirty.value = false
  load(file.value.path, keep)
}

// Claude may change the file while it is open: reload it when there are no edits here, else say so.
let timer: ReturnType<typeof setInterval> | undefined
async function poll() {
  if (!file.value || file.value.binary || saving.value || loading.value || document.hidden) return
  const path = file.value.path
  const st = await $fetch<{ hash: string } | null>('/api/code/stat', { query: { path } }).catch(() => undefined)
  if (st === undefined || !file.value || file.value.path !== path) return
  if (st === null) { banner.value = 'gone'; return }
  if (st.hash === file.value.hash) { if (banner.value === 'gone') banner.value = null; return }
  if (dirty.value) { if (banner.value !== 'conflict') banner.value = 'changed'; return }
  const at = editor?.view.scrollDOM.scrollTop ?? 0
  await load(path, range.value)
  if (!range.value.from && editor) editor.view.scrollDOM.scrollTop = at
}
watch(() => state.value.open, (open) => {
  clearInterval(timer)
  if (open) timer = setInterval(poll, 3000)
}, { immediate: true })
onBeforeUnmount(() => {
  clearInterval(timer)
  window.removeEventListener('pagehide', onPageHide)
  editor?.destroy()
})

watch(() => colorMode.value, m => editor?.setDark(m === 'dark'))
watch(dim, applyRange)

// Closing only hides the panel: its tabs, unsaved edits included, are there when it opens again.
function closePanel() {
  stash()
  persist()
  close()
}

// Shortcuts (Settings → Shortcuts): Go to file, Go to symbol, Find in file. Taken while the panel is open and the
// focus is in it, or on nothing that types (a button, the page); a reply box elsewhere keeps its keys.
const aside = useTemplateRef<HTMLElement>('aside')
const hotkeys = useHotkeys()
const cmKeys = computed<EditorKeys>(() => Object.fromEntries(EDITOR_KEYS.map((e) => {
  const now = hotkeys.value[`ed:${e.id}`] ?? e.key
  return [e.id, { now: now ? cmKey(now) : '', was: cmKey(e.key), search: e.search }]
}).concat([['openSearchPanel', { now: hotkeys.value.findInFile ? cmKey(hotkeys.value.findInFile) : '', was: 'Mod-f', search: true }]])))
watch(cmKeys, k => editor?.setKeys(k))
function mine(): boolean {
  if (!state.value.open) return false
  const a = document.activeElement as HTMLElement | null
  if (a && aside.value?.contains(a)) return true
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return false
  return !a || a === document.body || !(a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))
}
const palette = ref<'files' | 'symbols' | null>(null)
const fileList = ref<string[]>([])
const filesLoading = ref(false)
let filesRoot = ''
async function openFiles() {
  if (!root.value) { toast.add({ title: tr('No folder'), description: tr('Open a session first: Go to file searches its folder.'), icon: 'i-lucide-info' }); return }
  palette.value = 'files'
  if (filesRoot === root.value && fileList.value.length) return
  filesLoading.value = true
  try {
    const r = await $fetch<{ files: string[], truncated: boolean }>('/api/code/files', { query: { root: root.value } })
    fileList.value = r.files
    filesRoot = root.value
  } catch (e: any) {
    toast.add({ title: tr('Files not listed'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  } finally {
    filesLoading.value = false
  }
}
watch(root, () => { fileList.value = []; filesRoot = '' })
const fileItems = computed<PaletteItem[]>(() => fileList.value.map(f => ({ key: f, label: f })))
const symbolItems = ref<PaletteItem[]>([])
async function openSymbols() {
  const text = diff.value || (file.value && !file.value.binary) ? (isMd.value && !showCode.value ? mdText.value : editor?.text() ?? '') : ''
  const name = diff.value?.path ?? file.value?.path ?? ''
  if (!name || file.value?.binary) { toast.add({ title: tr('No symbols'), description: tr('Open a code file first.'), icon: 'i-lucide-info' }); return }
  const { findSymbols, SYMBOL_ICON } = await import('~/utils/symbols')
  const kinds = { function: tr('function'), method: tr('method'), class: tr('class'), type: tr('type'), heading: tr('heading') }
  symbolItems.value = findSymbols(text, name).map(s => ({ key: `${s.line}:${s.name}`, label: `${'  '.repeat(s.depth)}${s.name}`.trimStart(), detail: `${kinds[s.kind]} · ${s.line}`, icon: SYMBOL_ICON[s.kind], line: s.line }))
  palette.value = 'symbols'
}
function onPick(item: PaletteItem) {
  const which = palette.value
  palette.value = null
  if (which === 'files') { openFromTree(absolutePath(item.key, root.value)); return }
  if (!item.line) return
  if (canRender.value && !file.value?.binary) showCode.value = true // jump in the code view
  nextTick(() => editor?.goTo(item.line!))
}
const editorShown = computed(() => !!diff.value || (!!file.value && !file.value.binary && !(canRender.value && !showCode.value)))
onHotkey('quickOpen', () => { if (!mine()) return false; openFiles() })
onHotkey('goToSymbol', () => { if (!mine()) return false; openSymbols() })
// In a rendered view the browser's own find searches what is shown.
onHotkey('findInFile', () => { if (!mine() || !editorShown.value) return false; editor?.openSearch() })
// Search in files: the search column, focused, with the editor's one-line selection filled in.
const searcher = useTemplateRef<{ focus: (text?: string) => void }>('searcher')
onHotkey('searchFiles', () => {
  if (!mine() || !root.value) return false
  let text = ''
  const v = editorShown.value ? editor?.view : undefined
  if (v) {
    const sel = v.state.selection.main
    const t = v.state.sliceDoc(sel.from, sel.to)
    if (t && t.length <= 200 && !t.includes('\n')) text = t
  }
  mode.value = 'search'
  showTree.value = true
  nextTick(() => searcher.value?.focus(text))
})
onHotkey('nextTab', () => { if (!mine() || tabs.value.length < 2) return false; stepTab(1) })
onHotkey('prevTab', () => { if (!mine() || tabs.value.length < 2) return false; stepTab(-1) })
onHotkey('closeTab', () => { const t = activeTab(); if (!mine() || !t) return false; closeTab(t) })
function openHit(rel: string, line: number) {
  codePanel.open(`${absolutePath(rel, root.value)}:${line}`)
}

// Width: dragged by the right edge, kept in this browser.
const MIN_W = 360
const width = ref(760)
function setWidth(px: number) {
  width.value = Math.round(Math.min(window.innerWidth - 80, Math.max(MIN_W, px)))
  localStorage.setItem('obs-code-width', String(width.value))
}
onMounted(() => {
  window.addEventListener('pagehide', onPageHide)
  const t = tabsFor(tabRoot.value)
  tabs.value = t.tabs
  activeKey.value = t.active
  width.value = Math.max(MIN_W, Math.min(window.innerWidth - 80, Number(localStorage.getItem('obs-code-width')) || 760))
  showTree.value = localStorage.getItem('obs-code-tree') !== '0'
  const m = localStorage.getItem('obs-code-mode')
  mode.value = m === 'git' || m === 'search' ? m : 'code'
  treeW.value = Number(localStorage.getItem('obs-code-tree-width')) || TREE_DEFAULT
})
watch(showTree, v => localStorage.setItem('obs-code-tree', v ? '1' : '0'))
// The file tree's width: dragged by its right edge (double-click resets), kept in this browser.
const TREE_DEFAULT = 224
const treeW = ref(TREE_DEFAULT)
function setTreeW(px: number) {
  treeW.value = Math.round(Math.min(Math.max(140, width.value - 200), Math.max(140, px)))
  localStorage.setItem('obs-code-tree-width', String(treeW.value))
}
function dragTree(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  const left = (el.parentElement?.getBoundingClientRect().left ?? 0)
  const move = (m: PointerEvent) => setTreeW(m.clientX - left)
  el.setPointerCapture(e.pointerId)
  el.addEventListener('pointermove', move)
  el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), { once: true })
}
function drag(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  const move = (m: PointerEvent) => setWidth(m.clientX)
  el.setPointerCapture(e.pointerId)
  el.addEventListener('pointermove', move)
  el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), { once: true })
}

const rangeLabel = computed(() => {
  const { from, to } = range.value
  if (!from) return ''
  return to && to !== from ? tr('Lines {from}–{to}', { from, to }) : tr('Line {n}', { n: from })
})
</script>

<template>
  <Teleport to="body">
    <aside
      v-show="state.open"
      ref="aside"
      data-code-panel
      tabindex="-1"
      class="fixed left-0 inset-y-0 z-[45] flex flex-col outline-none border-r obs-border bg-[var(--obs-surface)] shadow-xl max-w-[100vw]"
      :style="{ width: `${width}px` }"
      :aria-label="tr('Code')"
    >
      <header class="h-10 shrink-0 flex items-center gap-1 pl-1.5 pr-1 border-b obs-border">
        <UIcon :name="diff ? 'i-lucide-file-diff' : 'i-lucide-file-code-2'" class="size-4 shrink-0 text-dimmed ml-1" />
        <span v-if="diff" class="min-w-0 truncate font-mono text-[12.5px] text-highlighted" :title="diff.abs">{{ diff.path }}</span>
        <span v-if="diff" class="shrink-0 rounded-sm bg-[var(--obs-accent-soft)] px-1.5 text-[11.5px] text-toned">{{ tr('changes · {label} · read-only', { label: diff.label }) }}</span>
        <span v-else class="min-w-0 truncate font-mono text-[12.5px] text-highlighted" :title="file?.path">{{ shownPath || tr('Code') }}</span>
        <span v-if="dirty" class="obs-dot bg-amber-500 shrink-0" :title="tr('Unsaved changes')" :aria-label="tr('Unsaved changes')" />
        <span v-if="rangeLabel" class="shrink-0 inline-flex items-center gap-0.5 rounded-sm bg-[var(--obs-accent-soft)] pl-1.5 text-[11.5px] text-toned tnum">
          {{ rangeLabel }}
          <button type="button" class="px-1 text-dimmed hover:text-highlighted" :title="tr('Clear the highlight (Esc in the editor)')" :aria-label="tr('Clear the highlight')" @click="clearRange"><UIcon name="i-lucide-x" class="size-3 align-[-2px]" /></button>
        </span>
        <div class="ml-auto flex items-center gap-0.5 shrink-0">
          <UButton
            v-if="range.from" size="xs" color="neutral" :variant="dim ? 'soft' : 'ghost'" icon="i-lucide-sun-dim"
            :aria-pressed="dim" :title="tr('Dim the other lines')" :aria-label="tr('Dim the other lines')" @click="dim = !dim"
          />
          <template v-if="canRender && !diff && !file?.binary">
            <UButton v-if="showCode" size="xs" color="neutral" variant="ghost" icon="i-lucide-eye" :label="tr('Preview')" :title="tr('Show it rendered')" @click="toggleMd" />
            <UButton v-else size="xs" color="neutral" variant="ghost" icon="i-lucide-code" :label="tr('Show code')" :title="tr('Show and edit the source')" @click="toggleMd" />
          </template>
          <UButton
            v-if="rendered && !isMd && previewSrc" size="xs" color="neutral" variant="ghost" icon="i-lucide-external-link"
            :to="previewSrc" target="_blank" external :title="tr('Open the preview in a new tab')" :aria-label="tr('Open the preview in a new tab')"
          />
          <template v-if="diff">
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-chevron-up" :title="tr('Previous change')" :aria-label="tr('Previous change')" @click="editor?.jumpChange(-1)" />
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-chevron-down" :title="tr('Next change')" :aria-label="tr('Next change')" @click="editor?.jumpChange(1)" />
          </template>
          <UButton v-if="root" size="xs" color="neutral" variant="ghost" icon="i-lucide-search" :title="tr('Go to file ({file}) · symbol ({symbol}) · find ({find})', { file: formatCombo(hotkeys.quickOpen), symbol: formatCombo(hotkeys.goToSymbol), find: formatCombo(hotkeys.findInFile) })" :aria-label="tr('Go to file')" @click="openFiles" />
          <UButton v-if="file" size="xs" color="neutral" variant="ghost" icon="i-lucide-rotate-cw" :title="tr('Reload from disk')" :aria-label="tr('Reload from disk')" @click="reload" />
          <UButton v-if="file && !file.binary" size="xs" color="primary" :variant="dirty ? 'solid' : 'ghost'" icon="i-lucide-save" :loading="saving" :disabled="!dirty" :title="tr('Save ({keys})', { keys: `${isMac ? '⌘' : 'Ctrl+'}S` })" :aria-label="tr('Save')" @click="save()" />
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :title="tr('Close')" :aria-label="tr('Close the code panel')" @click="closePanel" />
        </div>
      </header>

      <UContextMenu v-if="tabs.length" :items="tabMenu" size="sm" :ui="{ content: 'z-50 min-w-48' }">
        <div class="obs-code-tabs shrink-0 flex items-end overflow-x-auto border-b obs-border obs-surface-2" role="tablist" :aria-label="tr('Open files')" @contextmenu.capture="menuTab = null">
          <UTooltip
            v-for="t in tabs" :key="t.key" :delay-duration="300" :content="{ side: 'bottom', align: 'start' }" :ui="{ content: 'z-50 h-auto max-w-xl py-1', text: 'whitespace-normal break-all font-mono' }"
            :text="t.diff ? tr('Changes · {label} · {path}', { label: t.diff.label, path: t.diff.path }) : t.path"
          >
            <div
              role="tab" :aria-selected="t.key === activeKey" tabindex="0"
              class="group relative shrink-0 flex items-center gap-1 h-8 max-w-56 pl-2 pr-1 border-r obs-border cursor-pointer select-none text-[12px]"
              :class="t.key === activeKey ? 'bg-[var(--obs-surface)] text-highlighted' : 'text-muted hover:text-default hover:bg-elevated/50'"
              @contextmenu="menuTab = t" @click="activate(t)" @keydown.enter.prevent="activate(t)" @mousedown.middle.prevent @auxclick.middle.prevent="closeTab(t)"
            >
              <span v-if="t.key === activeKey" class="absolute inset-x-0 top-0 h-0.5 bg-[var(--obs-accent)]" aria-hidden="true" />
              <UIcon :name="t.diff ? 'i-lucide-file-diff' : 'i-lucide-file-code-2'" class="size-3.5 shrink-0 text-dimmed" />
              <span class="truncate font-mono" :class="t.diff && 'italic'">{{ tabLabel(t).name }}</span>
              <span v-if="tabLabel(t).dir" class="truncate text-dimmed text-[11px]">{{ tabLabel(t).dir }}</span>
              <button
                type="button" class="relative size-4 shrink-0 grid place-items-center rounded-sm hover:bg-accented"
                :title="tr('Close ({key} · middle-click)', { key: formatCombo(hotkeys.closeTab) })" :aria-label="tr('Close {name}', { name: tabLabel(t).name })" @click.stop="closeTab(t)"
              >
                <span v-if="tabDirty(t)" class="obs-dot bg-amber-500 group-hover:hidden" :aria-label="tr('Unsaved changes')" />
                <UIcon name="i-lucide-x" class="size-3" :class="tabDirty(t) ? 'hidden group-hover:block' : t.key === activeKey ? '' : 'opacity-0 group-hover:opacity-100'" />
              </button>
            </div>
          </UTooltip>
        </div>
      </UContextMenu>

      <div v-if="banner" class="shrink-0 flex items-center gap-2 px-3 py-1.5 text-[12.5px] border-b obs-border bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" role="status">
        <UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0" />
        <span v-if="banner === 'gone'" class="flex-1">{{ tr('This file was deleted or moved on disk.') }}</span>
        <span v-else class="flex-1">{{ banner === 'conflict' ? tr('Not saved: the file changed on disk since you opened it.') : tr('The file changed on disk (Claude may have edited it). You have unsaved changes here.') }}</span>
        <template v-if="banner !== 'gone'">
          <UButton size="xs" color="neutral" variant="outline" :label="tr('Load theirs')" @click="dirty = false; reload()" />
          <UButton size="xs" color="warning" variant="solid" :label="tr('Overwrite with mine')" @click="save(true)" />
        </template>
        <UButton v-else size="xs" color="neutral" variant="outline" :label="tr('Save as new')" :disabled="!dirty" @click="save(true)" />
      </div>

      <div class="flex-1 min-h-0 flex">
        <!-- A: rail. Clicking the open mode again hides its column. -->
        <div class="w-9 shrink-0 flex flex-col items-center gap-1 py-1.5 border-r obs-border" role="toolbar" aria-orientation="vertical" :aria-label="tr('Panel mode')">
          <UButton
            icon="i-lucide-files" size="sm" color="neutral" :variant="mode === 'code' && showTree ? 'soft' : 'ghost'" :disabled="!root"
            :aria-pressed="mode === 'code'" :aria-label="tr('Files')" :title="tr('Files')" @click="railClick('code')"
          />
          <UButton
            icon="i-lucide-git-branch" size="sm" color="neutral" :variant="mode === 'git' && showTree ? 'soft' : 'ghost'" :disabled="!root"
            :aria-pressed="mode === 'git'" :aria-label="tr('Git changes')" :title="tr('Git: commits and their changes')" @click="railClick('git')"
          />
          <UButton
            icon="i-lucide-search" size="sm" color="neutral" :variant="mode === 'search' && showTree ? 'soft' : 'ghost'" :disabled="!root"
            :aria-pressed="mode === 'search'" :aria-label="tr('Search in files')" :title="tr('Search in files ({key})', { key: formatCombo(hotkeys.searchFiles) })" @click="railClick('search')"
          />
        </div>
        <!-- B: folder tree, or commits (top) and changed files (bottom) -->
        <nav v-if="showTree && root" class="relative shrink-0 border-r obs-border obs-surface-2 min-h-0" :style="{ width: `${treeW}px` }" :aria-label="mode === 'git' ? 'Git' : mode === 'search' ? tr('Search') : tr('Files')">
          <CodeTree v-if="mode === 'code'" :root="root" :current="file?.path ?? null" @open="openFromTree" />
          <CodeSearch v-else-if="mode === 'search'" ref="searcher" :root="root" :dirty="dirtyPaths" @open="openHit" @replaced="poll" />
          <CodeGit v-else :root="root" :current="(pendingDiff ?? diff)?.abs ?? null" :busy="!!pendingDiff" @open="openDiff" />
          <div
            role="separator" aria-orientation="vertical" :aria-label="tr('Resize the file tree')" :aria-valuenow="treeW" tabindex="0" :title="tr('Drag to resize · double-click to reset')"
            class="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none select-none outline-none hover:bg-[var(--obs-accent)]/40 focus-visible:bg-[var(--obs-accent)]/60"
            @pointerdown="dragTree" @mousedown.prevent @dblclick="setTreeW(TREE_DEFAULT)"
            @keydown.left.prevent="setTreeW(treeW - 24)" @keydown.right.prevent="setTreeW(treeW + 24)"
          />
        </nav>
        <div class="flex-1 min-w-0 min-h-0 relative">
          <CodePalette
            v-if="palette" :key="palette" :items="palette === 'files' ? fileItems : symbolItems" :loading="palette === 'files' && filesLoading" :keep-order="palette === 'symbols'"
            :placeholder="palette === 'files' ? tr('Go to a file in {folder}…', { folder: root.split('/').pop() }) : tr('Go to a function, class or heading…')"
            :empty="palette === 'symbols' ? tr('No functions, classes or headings found in this file') : undefined"
            @pick="onPick" @close="palette = null"
          />
          <div ref="host" class="absolute inset-0" :class="file || diff ? '' : 'invisible'" />
          <!-- Another file or diff on its way: the old one stays, dimmed, until the new one is there. -->
          <div v-if="loading && (file || diff)" class="absolute inset-0 z-[2] grid place-items-center bg-[var(--obs-surface)]/60" role="status" :aria-label="tr('Opening')">
            <UIcon name="i-lucide-loader" class="size-5 text-muted animate-spin" />
          </div>
          <div v-if="rendered && isMd" class="absolute inset-0 z-[1] overflow-y-auto bg-[var(--obs-surface)] px-6 py-5 text-sm" @click.capture="onMdClick">
            <Markdown :text="mdText" />
          </div>
          <div v-else-if="rendered && kind && previewSrc" class="absolute inset-0 z-[1] bg-[var(--obs-surface)]">
            <FilePreview :url="previewSrc" :kind="kind" :name="fileName" :rev="previewRev" />
          </div>
          <div v-if="!file && !diff" class="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted">
            <p v-if="loading" class="inline-flex items-center gap-2"><UIcon name="i-lucide-loader" class="size-4 animate-spin" />{{ tr('Opening…') }}</p>
            <p v-else-if="error" class="text-error break-all">{{ error }}</p>
            <p v-else-if="mode === 'git'">{{ tr('Select one or more commits, then a changed file.') }}</p>
            <p v-else>{{ tr('Click a file name in the conversation, or pick one from the tree.') }}</p>
          </div>
        </div>
      </div>

      <div
        role="separator" aria-orientation="vertical" :aria-label="tr('Resize the code panel')" :aria-valuenow="width" tabindex="0" :title="tr('Drag to resize')"
        class="absolute inset-y-0 -right-1 w-2 cursor-col-resize touch-none select-none outline-none hover:bg-[var(--obs-accent)]/40 focus-visible:bg-[var(--obs-accent)]/60"
        @pointerdown="drag" @mousedown.prevent
        @keydown.left.prevent="setWidth(width - 40)" @keydown.right.prevent="setWidth(width + 40)"
      />
    </aside>
  </Teleport>
</template>

<style scoped>
.obs-code-tabs { scrollbar-width: thin; }
</style>
