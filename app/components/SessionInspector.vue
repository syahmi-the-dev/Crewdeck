<script setup lang="ts">
import type { ActivityEvent, Attachment, ChatEntry, DeskLive, DeskQueued, SessionView, TaskItem } from '#shared/types'
import { RAW_DAYS, totalTokens, WORKING_STATUSES } from '#shared/types'

// `docked`: shown as a pane of the Live overview instead of the slide-over (no close button).
const props = defineProps<{ sessionId: string, docked?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const liveStore = useLive()
const bubbles = useChatBubbles()
const now = useNow()
const route = useRoute()
const router = useRouter()

interface ToolRow { id: string, agent_id: string, tool_name: string, input_summary: string | null, started_at: number, ended_at: number | null, duration_ms: number | null, ok: number | null, error: string | null }
interface Detail {
  session: SessionView
  tools: ToolRow[]
  tasks: TaskItem[]
  files: { path: string, tool: string, agent_id: string, ts: number, edits: number }[]
  approvals: { id: number, tool_name: string | null, input_summary: string | null, requested_at: number, resolved_at: number | null, outcome: string | null }[]
  timeline: { id: number, ts: number, agent_id: string | null, kind: string, tool_name: string | null, summary: string, tone: string }[]
  usageByModel: { model: string | null, input: number, output: number, cacheRead: number, cacheWrite: number }[]
  messages: { id: number, ts: number, role: 'user' | 'assistant', via: 'ide' | 'observer' | null, text: string, attachments: Attachment[] }[]
  /** Your messages and Claude's thinking, text and tool calls, oldest first (server/api/sessions/[id].get.ts). */
  chat: ChatEntry[]
}

const closeBtn = useTemplateRef<{ $el: HTMLElement }>('closeBtn')
// Slide-over: the caret starts in the reply box when the session takes replies (it renders once the data is in);
// otherwise on Close. Once only, so a reply box that comes back later never steals the focus.
let focusedOnOpen = false
onMounted(() => setTimeout(() => { if (!focusedOnOpen) closeBtn.value?.$el?.focus?.() }, 50))
const detail = ref<Detail | null>(null)
const error = ref<string | null>(null)
async function load() {
  try {
    detail.value = await $fetch<Detail>(`/api/sessions/${props.sessionId}`)
    error.value = null
    live.value = s.value?.desk?.live ?? null
  } catch (e: any) {
    error.value = errorText(e, tr('Could not load this session'))
  }
}
load()

// Refresh when this session changes (a hook event, or a finished message in a New Chat), at most about once a second.
let timer: ReturnType<typeof setTimeout> | null = null
watch(() => [liveStore.value.sessions[props.sessionId]?.lastEventAt, liveStore.value.sessions[props.sessionId]?.desk?.seq], () => {
  if (timer) return
  timer = setTimeout(() => { timer = null; load() }, 900)
})
onBeforeUnmount(() => timer && clearTimeout(timer))

const s = computed(() => liveStore.value.sessions[props.sessionId] ?? detail.value?.session ?? null)
/** The approval box shows; the conversation gives it room. */
const asking = computed(() => s.value?.status === 'needs_approval' && !!(s.value.openApproval || s.value.statusDetail))
// File names in this conversation open in the code panel, relative to the session's folder (also the tree's root).
provide('obs-session-id', computed(() => props.sessionId))
provide('obs-code-root', computed(() => s.value?.projectPath || null))
const codePanel = useCodePanel()

// New Chat: the block Claude is streaming now. When it finishes the server clears it, but it stays on screen until
// the reload brings the same block from the transcript, so nothing blinks out in between.
const live = ref<DeskLive | null>(null)
watch(() => s.value?.desk?.live, (v) => { if (v) live.value = v })
const liveEntry = computed<ChatEntry | null>(() => {
  const v = live.value
  if (!v || !(WORKING_STATUSES as string[]).includes(s.value?.status ?? '')) return null
  const last = detail.value?.chat?.at(-1)
  if (v.kind === 'text') return last?.kind === 'assistant' && last.text === v.text ? null : { kind: 'assistant', key: 'live', ts: now.value, text: v.text || '…' }
  if (v.kind === 'thinking') return last?.kind === 'thinking' && last.text === v.text ? null : { kind: 'thinking', key: 'live', ts: now.value, text: v.text }
  return last?.kind === 'tool' && !last.result && last.name === v.text ? null : { kind: 'tool', key: 'live', ts: now.value, name: v.text, summary: null, input: null, result: null }
})
// Hidden thinking (outside New Chat) is noise in a long conversation: only the newest stays, as a marker.
const thinking = useThinkingMode()
// Empty thinking (no summary shared) only as the newest line's "∴ Thought" marker. Settings → Claude's thinking can
// hide all of it, or keep only thinking whose next line is a reply to you (not a tool call).
const chatShown = computed(() => (detail.value?.chat ?? []).filter((m, i, all) => {
  if (m.kind !== 'thinking') return true
  if (thinking.value === 'none') return false
  if (thinking.value === 'reply') return all.slice(i + 1).find(n => n.kind !== 'thinking')?.kind === 'assistant'
  return !!m.text || i === all.length - 1
}))
// Tool calls in a row fold into one ToolGroup; anything else (text, thinking, a message) ends the run. TodoWrite (and Claude Desktop's plan) stays
// visible on its own as the task list, and so does a file edit with its diff (Settings → Show code changes). A group's key follows the line before it, so it stays open while it grows.
type ToolEntry = Extract<ChatEntry, { kind: 'tool' }>
const chatBlocks = computed(() => {
  const out: ({ key: string, entry: ChatEntry } | { key: string, tools: ToolEntry[] })[] = []
  // Live thinking only with "show all": whether it leads into a reply is known once the reply comes.
  const streaming = liveEntry.value && (liveEntry.value.kind !== 'thinking' || thinking.value === 'all') ? liveEntry.value : null
  for (const m of streaming ? [...chatShown.value, streaming] : chatShown.value) {
    if (m === nextStep.value) continue // drawn as the card at the end
    const last = out.at(-1)
    if (m.kind !== 'tool' || Array.isArray(m.input?.todos) || m.diff || m.answers) out.push({ key: m.key, entry: m })
    else if (last && 'tools' in last) last.tools.push(m)
    else out.push({ key: `tools-after-${last?.key ?? 'start'}`, tools: [m] })
  }
  return out
})
// The "next step" card (Claude Desktop's, or a New Chat's next_step tool) of the turn that ended last: gone once you answered or Claude works again.
const nextStep = computed(() => {
  if ((WORKING_STATUSES as string[]).includes(s.value?.status ?? '')) return null
  const m = chatShown.value.findLast(e => e.kind === 'user' || (e.kind === 'tool' && isNextStep(e.name)))
  return m?.kind === 'tool' ? m : null
})
const nextActions = computed(() => (Array.isArray(nextStep.value?.input?.actions) ? nextStep.value!.input!.actions : []).map((a: any) => String(a?.label ?? '').replace(/^[\s/]+/, '')).filter(Boolean) as string[])
// Without a leading "/": the labels are Claude's words, so a click never runs a command.
// The reply box is there: a New Chat, or a session whose hook waits for (or queues) a reply.
const canReply = computed(() => deskChat.value || s.value?.reply?.mode === 'queue' || (s.value?.reply?.mode === 'now' && !!s.value.reply.until && s.value.reply.until > now.value))

// Replies pinned as chapters; the menu marks the one the top of the chat belongs to.
const { chapters, isChapter, toggle: toggleChapter } = useChapters(toRef(props, 'sessionId'))
const chapterNow = ref<string | null>(null)
const replyLoaded = (key: string) => finalKeys.value.has(key)
function findChapter() {
  const el = chat.value
  if (!el || !chapters.value.length) return
  const top = el.getBoundingClientRect().top + 24
  const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 8
  let key: string | null = null
  for (const n of el.querySelectorAll<HTMLElement>('[data-reply]')) {
    if (!atEnd && n.getBoundingClientRect().top > top) break
    if (isChapter(n.dataset.reply!)) key = n.dataset.reply!
  }
  chapterNow.value = key
}
function goChapter(key: string | null) {
  const el = chat.value
  const n = key ? el?.querySelector<HTMLElement>(`[data-reply="${CSS.escape(key)}"]`) : null
  if (!el || (key && !n)) return
  el.scrollTo({ top: n ? el.scrollTop + n.getBoundingClientRect().top - el.getBoundingClientRect().top - 4 : 0, behavior: 'smooth' })
}
watch(chapters, () => nextTick(findChapter))

// Fork: a New Chat that goes on from one of Claude's replies (its transcript line is the key's first part).
const forking = ref<string | null>(null)
async function forkAt(key: string) {
  if (forking.value) return
  forking.value = key
  try {
    const r = await $fetch<{ id: string }>(`/api/desk/${props.sessionId}/fork`, { method: 'POST', body: { at: key.split(':')[0] } })
    toast.add({ title: tr('Forked into a New Chat'), description: tr('It knows everything up to that reply. Type its first message.'), icon: 'i-lucide-git-fork', duration: 4000 })
    router.replace({ query: { ...route.query, session: r.id } })
  } catch (e: any) {
    toast.add({ title: tr('Not forked'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  } finally { forking.value = null }
}
// "Ask beside the chat": /btw in the reply box, naming the reply; what you had typed stays behind it.
function askAside(text: string) {
  reply.value = `/btw About "${chapterTitle(text)}": ${reply.value.replace(/^\/btw\s+(About ".*?": )?/, '')}`
  replyBox.value?.focus()
}

// Claude's last text before your next message (or the end, once the turn is over): its final reply, shown in a bubble.
const finalKeys = computed(() => {
  const out = new Set<string>()
  let candidate: string | null = null
  for (const m of chatShown.value) {
    if (m.kind === 'user') { if (candidate) out.add(candidate); candidate = null } else if (m.kind === 'assistant') candidate = m.key
    else if (m.kind === 'tool') candidate = null
  }
  if (candidate && !(WORKING_STATUSES as string[]).includes(s.value?.status ?? '')) out.add(candidate)
  return out
})
const agentName = (id: string | null) => {
  if (!id || id === props.sessionId) return tr('Session')
  const a = s.value?.agents.find(x => x.id === id)
  return a ? `${titleCase(a.type)} #${shortId(a.id)}` : `#${shortId(id)}`
}

// ?agent=<id> (a subagent clicked in Crew): scroll to it, highlight it, expand its report.
const focusAgent = computed(() => (typeof route.query.agent === 'string' ? route.query.agent : null))
watch([focusAgent, () => !!s.value], ([id, ready]) => {
  if (id && ready) nextTick(() => document.querySelector(`[data-agent="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
}, { immediate: true })

const tabs = [
  { value: 'overview', label: tr('Overview'), icon: 'i-lucide-layout-dashboard' },
  { value: 'timeline', label: tr('Timeline'), icon: 'i-lucide-list-tree' },
  { value: 'tools', label: tr('Tool calls'), icon: 'i-lucide-wrench' },
  { value: 'tasks', label: tr('Tasks'), icon: 'i-lucide-list-checks' },
  { value: 'files', label: tr('Files changed'), icon: 'i-lucide-file-diff' },
  { value: 'raw', label: tr('Raw events'), icon: 'i-lucide-braces' }
]
const tab = computed({
  get: () => (typeof route.query.tab === 'string' ? route.query.tab : 'overview'),
  set: v => router.replace({ query: { ...route.query, tab: v } })
})

const hideTools = ref(true)
// Overview's Activity: this session's events, like Live activity (the main agent's tool calls left out; a subagent's
// under "Subagent actions"), newest first.
const activity = computed<ActivityEvent[]>(() => (detail.value?.timeline ?? [])
  .filter(e => e.kind !== 'tool.finished' && (e.kind !== 'tool.started' || !!e.agent_id))
  .slice(0, 300)
  .map(e => ({ id: e.id, ts: e.ts, sessionId: props.sessionId, agentId: e.agent_id, projectId: null, projectName: s.value?.projectName ?? null, kind: e.kind, toolName: e.tool_name, summary: e.summary, tone: e.tone } as ActivityEvent)))
// Overview's side column (Subagents, Usage, Activity): hidden or shown, kept in this browser.
const sideOpen = ref(true)
onMounted(() => { sideOpen.value = localStorage.getItem('observer:inspector-side') !== 'closed' })
watch(sideOpen, v => localStorage.setItem('observer:inspector-side', v ? 'open' : 'closed'))
const timeline = computed(() => (detail.value?.timeline ?? []).filter(e => !hideTools.value || !['tool.started', 'tool.finished'].includes(e.kind)))
// Raw events: the text of each open one, fetched when it is opened.
const openRaw = ref<Record<number, string>>({})
async function toggleRaw(id: number) {
  if (id in openRaw.value) { delete openRaw.value[id]; return }
  openRaw.value[id] = tr('Loading…')
  let text: string
  try {
    const { payload } = await $fetch<{ payload: unknown }>(`/api/events/${id}`)
    text = payload === null ? tr('No hook data for this event: it is kept for {n} days, and what Crewdeck adds itself has none.', { n: RAW_DAYS }) : JSON.stringify(payload, null, 2)
  } catch (e) {
    text = errorText(e)
  }
  if (id in openRaw.value) openRaw.value[id] = text
}

const tokenRows = computed(() => {
  const t = s.value?.tokens
  if (!t) return []
  return [
    { label: tr('Input'), value: t.input },
    { label: tr('Output'), value: t.output },
    { label: tr('Cache read'), value: t.cacheRead },
    { label: tr('Cache write'), value: t.cacheWrite }
  ]
})

// The conversation card fills the visible pane; the chat opens scrolled to the newest message and
// follows new ones only while you are at the bottom (reading older messages is never interrupted).
const scroller = useTemplateRef<HTMLElement>('scroller')
const chat = useTemplateRef<HTMLElement>('chat')
const paneH = ref(0)
let ro: ResizeObserver | null = null
watch(scroller, (el) => {
  ro?.disconnect()
  if (!el) return
  ro = new ResizeObserver(() => { paneH.value = el.clientHeight })
  ro.observe(el)
}, { immediate: true })
onBeforeUnmount(() => ro?.disconnect())
// Overview's chat card fills the visible pane; the side column beside it gets the same height and scrolls inside.
const chatH = computed(() => paneH.value && (detail.value?.messages?.length || s.value?.lastPrompt || s.value?.lastMessage) ? `${Math.max(420, paneH.value)}px` : null)
// Shown greyed at once, before the server confirms; the server's own state replaces it.
const pendingReply = ref<string | null>(null)
// When it was sent: it stays until a message of yours from then on is in the conversation. (Claude's reply ending the
// turn arrives first when you send mid-turn; Claude Code takes your message only after that.)
let pendingAt = 0
// Messages a New Chat's Claude has not taken in yet: the server knows them, so they are here again after closing the
// panel. One it has just taken stays until the reloaded conversation has it (at most 8 s, if it never comes).
const taken = ref<(DeskQueued & { at: number })[]>([])
const takenBack = new Set<string>() // by Edit or Delete: these are gone, not taken in by Claude
const inChat = (q: DeskQueued) => detail.value?.chat?.some(e => e.kind === 'user' && e.ts >= q.ts - 2000 && e.text === q.text)
const waiting = computed(() => s.value?.desk?.queued ?? [])
const waitingShown = computed(() => [...taken.value.filter(q => now.value - q.at < 8000), ...waiting.value].filter(q => !inChat(q)))
watch(waiting, (q, prev) => {
  if (q.some(m => m.ts >= pendingAt - 2000)) { pendingReply.value = null; pendingFiles.value = [] }
  taken.value = [...taken.value.slice(-9), ...prev.filter(m => !takenBack.has(m.key) && !q.some(n => n.key === m.key)).map(m => ({ ...m, at: Date.now() }))]
})
let pinned = true
function onChatScroll() {
  const el = chat.value
  if (el) pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  findPrompt()
  findChapter()
}
// Scrolled up: the header names your prompt that the part at the top of the chat answers (the last one above it).
const promptKey = ref<string | null>(null)
function findPrompt() {
  const el = chat.value
  if (!el || pinned) return (promptKey.value = null)
  const top = el.getBoundingClientRect().top + 8
  let key: string | null = null
  for (const n of el.querySelectorAll<HTMLElement>('[data-prompt]')) {
    if (n.getBoundingClientRect().top > top) break
    key = n.dataset.prompt!
  }
  promptKey.value = key
}
const promptInView = computed(() => (promptKey.value ? chatShown.value.find((m): m is Extract<ChatEntry, { kind: 'user' }> => m.kind === 'user' && m.key === promptKey.value) : undefined))
function scrollChat(to: 'prompt' | 'end') {
  const el = chat.value
  if (!el) return
  const n = to === 'prompt' ? el.querySelector<HTMLElement>(`[data-prompt="${CSS.escape(promptKey.value ?? '')}"]`) : null
  el.scrollTo({ top: n ? el.scrollTop + n.getBoundingClientRect().top - el.getBoundingClientRect().top - 4 : el.scrollHeight, behavior: 'smooth' })
}
// A new session or a return to the Overview tab opens at the bottom again.
watch([() => props.sessionId, chat], () => { pinned = true; promptKey.value = null }, { flush: 'pre' })
watch(
  () => [chat.value, paneH.value, detail.value?.chat?.at(-1)?.key, detail.value?.chat?.length, s.value?.reply?.queued, pendingReply.value, waitingShown.value.length, s.value?.status, s.value?.lastMessage, s.value?.openApproval?.id, liveEntry.value?.kind, live.value?.text?.length],
  () => { if (pinned) nextTick(() => { if (chat.value) chat.value.scrollTop = chat.value.scrollHeight }) },
  { flush: 'post' }
)

const reply = ref('')
// An unsent message survives closing the panel (or a reload): kept per session in this browser until it is sent.
// Attached files are not kept.
const draftKey = `observer:draft:${props.sessionId}`
onMounted(() => { if (!reply.value) reply.value = localStorage.getItem(draftKey) ?? '' })
watch(reply, (v) => { if (v.trim()) localStorage.setItem(draftKey, v); else localStorage.removeItem(draftKey) })
const sending = ref(false)
const replyError = ref<string | null>(null)
let cancelled: string | null = null
watch(() => s.value?.reply?.queued, (q, prev) => {
  // Delivered: the live update clears the queue ~1 s before the conversation reload shows the message,
  // so keep it greyed until then instead of letting it blink out.
  pendingReply.value = !q && prev && prev !== cancelled ? prev : null
  pendingAt = Date.now() - 5000
  pendingFiles.value = []
})
watch(() => props.sessionId, () => { pendingReply.value = null; pendingFiles.value = []; taken.value = [] }, { flush: 'post' })
watch(() => detail.value?.chat, (c) => {
  if (pendingReply.value && c?.some(e => e.kind === 'user' && e.ts >= pendingAt - 2000)) {
    pendingReply.value = null
    pendingFiles.value = []
  }
})
watch(() => props.sessionId, () => { live.value = null })

// The reply box grows with its text (up to max-h-60, then it scrolls) and shrinks back after sending.
const replyBox = useTemplateRef<HTMLTextAreaElement>('replyBox')
watch(replyBox, (el) => {
  if (!el || focusedOnOpen || props.docked) return
  focusedOnOpen = true
  setTimeout(() => el.focus({ preventScroll: true }), 60) // after the slide-over's own focus on open
})
watch([reply, replyBox], () => nextTick(() => {
  const el = replyBox.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
  // The chat above just got shorter: keep its newest message in view.
  if (pinned && chat.value) chat.value.scrollTop = chat.value.scrollHeight
}), { flush: 'post' })

// Files for the next reply: the + menu, pasted into the box, or dragged onto the conversation. Uploaded on send, then named in the reply.
const files = ref<File[]>([])
const pendingFiles = ref<string[]>([])
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
function addFiles(list: ArrayLike<File> | null | undefined) {
  if (!list?.length) return
  const merged = mergeFiles(files.value, list)
  replyError.value = merged.error
  files.value = merged.files
}
const drop = useFileDrop(addFiles, () => canReply.value)
function onReplyPaste(e: ClipboardEvent) {
  if (!e.clipboardData?.files.length) return
  e.preventDefault()
  addFiles(e.clipboardData.files)
}

// A chat started with New Chat: messages are real user turns, and its model and permission mode can be switched.
const deskLive = computed(() => !!s.value?.desk?.alive)
// A New Chat whose process ended (closed, server restarted): sending resumes it.
const deskChat = computed(() => deskLive.value || s.value?.source === 'Desk')
const DESK_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const DESK_MODES = [
  { value: 'auto', label: tr('Auto'), description: tr('Runs what it judges lower-risk, blocks the rest, rarely asks') },
  { value: 'default', label: tr('Ask before acting'), description: tr('Asks before edits and most commands') },
  { value: 'acceptEdits', label: tr('Accept edits'), description: tr('Edits project files without asking') },
  { value: 'plan', label: tr('Plan first'), description: tr('Explores and presents a plan before editing') }
]
const modeItems = computed(() => DESK_MODES.map(m => ({ ...m, type: 'checkbox' as const, checked: m.value === s.value?.desk?.mode, onSelect: () => setDesk({ mode: m.value }) })))
const modeLabel = computed(() => DESK_MODES.find(m => m.value === s.value?.desk?.mode)?.label ?? s.value?.desk?.mode ?? '')
async function setDesk(body: { model?: string, mode?: string, effort?: string, ultracode?: boolean }) {
  try {
    await $fetch(`/api/desk/${props.sessionId}/settings`, { method: 'POST', body })
  } catch (e: any) {
    replyError.value = errorText(e, tr('Could not change it'))
  }
}

// The gauge's "Compact now": a /compact turn, as typed (New Chat only).
const compactNow = () => sendNow('/compact')
/** Send `text` as your message; a draft in the reply box stays. */
async function sendNow(text: string) {
  if (sending.value) return
  const draft = reply.value
  const draftFiles = files.value
  reply.value = text
  files.value = []
  await sendReply()
  if (!replyError.value) { reply.value = draft; files.value = draftFiles }
}
// Rename: inline on the title (double-click, or ⋯ → Rename). A running New Chat is told too, like /rename.
const renaming = ref(false)
const renameText = ref('')
const renameInput = useTemplateRef<HTMLInputElement>('renameInput')
function startRename() {
  renameText.value = s.value?.title ?? ''
  renaming.value = true
  nextTick(() => { renameInput.value?.focus(); renameInput.value?.select() })
}
async function saveRename() {
  if (!renaming.value) return
  renaming.value = false
  const t = renameText.value.replace(/\s+/g, ' ').trim()
  if (t === (s.value?.title ?? '')) return
  try {
    await $fetch(`/api/sessions/${props.sessionId}/rename`, { method: 'POST', body: { title: t } })
  } catch (e: any) {
    toast.add({ title: tr('Not renamed'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}
// /resume and "Continue in New Chat": the session goes on here as a New Chat; the panel switches to it.
const resumePicker = useTemplateRef<{ show: (text?: string) => void }>('resumePicker')
async function continueSession(target: string, from?: string) {
  try {
    const r = await $fetch<{ id: string }>('/api/desk/continue', { method: 'POST', body: { target, from } })
    if (r.id !== props.sessionId) router.replace({ query: { ...route.query, session: r.id } })
  } catch (e: any) {
    toast.add({ title: tr('Could not continue it here'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}
// /clear moved this chat to a new session: follow it.
watch(() => s.value?.desk?.movedTo, (to) => {
  if (to && to !== props.sessionId) router.replace({ query: { ...route.query, session: to } })
})
const memoryFiles = useTemplateRef<{ show: () => void }>('memoryFiles')
// Rewind (New Chat, not while Claude works): the link on your messages opens DeskRewind; a forked chat takes the panel
// and gets the message back in its reply box.
const rewinder = useTemplateRef<{ show: (ts: number) => void }>('rewinder')
const canRewind = computed(() => deskChat.value && !!s.value && !['thinking', 'running_tool', 'waiting_subagent'].includes(s.value.status) && !s.value.desk?.movedTo)
function rewound(id: string, text: string) {
  if (id === props.sessionId) { if (!reply.value.trim()) reply.value = text; return }
  localStorage.setItem(`observer:draft:${id}`, text)
  router.replace({ query: { ...route.query, session: id } })
}
// A session in a Claude Code worktree (<repo>/.claude/worktrees/<name>) works on branch worktree-<name> (Claude Code's naming).
const worktreeBranch = computed(() => {
  const m = /[\\/]\.claude[\\/]worktrees[\\/]([^\\/]+)/i.exec(s.value?.cwd ?? '')
  return m ? `worktree-${m[1]}` : null
})
const remote = useTemplateRef<{ toggle: (on: boolean) => Promise<void>, show: () => void }>('remote')
const mcp = useTemplateRef<{ show: () => void }>('mcp')
async function sendReply() {
  const text = reply.value.trim()
  const chosen = files.value
  if ((!text && !chosen.length) || sending.value) return
  // "/btw question" in a New Chat: a side question, answered without interrupting the turn (not a message).
  const btw = deskLive.value && !chosen.length ? /^\/btw\s+([\s\S]+)$/.exec(text) : null
  if (btw) {
    try {
      await $fetch(`/api/desk/${props.sessionId}/btw`, { method: 'POST', body: { question: btw[1] } })
      reply.value = ''
      replyError.value = null
    } catch (e: any) {
      replyError.value = errorText(e, tr('Could not ask'))
    }
    return
  }
  // "/resume [search]" in a New Chat: pick an earlier session of the folder (headless Claude Code can't switch itself).
  const res = deskChat.value && !chosen.length ? /^\/resume(?:\s+([\s\S]*))?$/i.exec(text) : null
  if (res) {
    reply.value = ''
    return resumePicker.value?.show(res[1]?.trim() ?? '')
  }
  // "/mcp" in a New Chat: the MCP list (headless Claude Code only prints a one-line count for it).
  if (deskLive.value && !chosen.length && /^\/mcp$/i.test(text)) {
    reply.value = ''
    return mcp.value?.show()
  }
  // "/remote-control" (or /rc) in a New Chat: Remote Control on, like Claude Code's command (not a message).
  if (deskLive.value && !chosen.length && /^\/(remote-control|rc)$/i.test(text)) {
    reply.value = ''
    return remote.value?.toggle(true)
  }
  const ultra = deskLive.value && !chosen.length ? /^\/effort\s+ultracode(?:\s+(on|off))?$/i.exec(text) : null
  if (ultra) {
    reply.value = ''
    return setDesk({ ultracode: ultra[1]?.toLowerCase() !== 'off' })
  }
  // "/model x" and "/effort x" in a New Chat switch it at once, like the dropdowns (no turn needed).
  const sw = deskLive.value && !chosen.length ? /^\/(model|effort)\s+(\S+)$/.exec(text) : null
  if (sw && (sw[1] === 'model' || DESK_EFFORTS.includes(sw[2]!.toLowerCase()))) {
    reply.value = ''
    return setDesk({ [sw[1]!]: sw[2]!.toLowerCase() })
  }
  sending.value = true
  replyError.value = null
  pendingReply.value = text || (chosen.length === 1 ? 'See the attached file.' : 'See the attached files.')
  pendingAt = Date.now()
  pendingFiles.value = chosen.map(f => f.name)
  reply.value = ''
  files.value = []
  try {
    const refs = await uploadFiles(chosen)
    await $fetch(deskChat.value ? `/api/desk/${props.sessionId}/send` : `/api/sessions/${props.sessionId}/reply`, { method: 'POST', body: { text, attachments: refs } })
  } catch (e: any) {
    // The draft comes back so it can be pasted into Claude Code instead.
    pendingReply.value = null
    pendingFiles.value = []
    reply.value = text
    files.value = chosen
    replyError.value = errorText(e, tr('Could not send'))
  } finally {
    sending.value = false
  }
}
async function dismissBtw(id: string) {
  await $fetch(`/api/desk/${props.sessionId}/btw`, { method: 'DELETE', query: { btw: id } }).catch(() => {})
}
// Edit or Delete on a message Claude has not read yet: a New Chat's (`key`), or the queued reply of any other session.
// Edit puts it back in the box, above what is typed there already.
const takingBack = ref(false)
async function takeBack(edit: boolean, key?: string) {
  if (takingBack.value) return
  takingBack.value = true
  replyError.value = null
  if (key) takenBack.add(key)
  else cancelled = s.value?.reply?.queued ?? null
  try {
    const was = await $fetch<{ text: string, attachments: Attachment[] }>(key ? `/api/desk/${props.sessionId}/queued` : `/api/sessions/${props.sessionId}/reply`, { method: 'DELETE', query: { key } })
    if (!edit) return
    const text = was.attachments.length && /^See the attached files?\.$/.test(was.text) ? '' : was.text
    reply.value = [text, reply.value].filter(t => t.trim()).join('\n\n')
    if (reply.value) localStorage.setItem(draftKey, reply.value) // also when the panel was closed meanwhile
    replyBox.value?.focus()
    if (was.attachments.length) addFiles(await fetchFiles(was.attachments))
  } catch (e: any) {
    if (key) takenBack.delete(key)
    replyError.value = errorText(e, tr('Could not cancel'))
  } finally {
    takingBack.value = false
  }
}
// Send now on a waiting message: only a shell command can be moved out of its way (a subagent is moved by itself).
const sendingNow = ref(false)
const canSendNow = computed(() => ['Bash', 'PowerShell'].includes(s.value?.openTool ?? ''))
watch(() => waiting.value.length, (n) => { if (!n) sendingNow.value = false })
async function sendWaiting() {
  sendingNow.value = true
  replyError.value = null
  try { await $fetch(`/api/desk/${props.sessionId}/send-now`, { method: 'POST' }) } catch (e: any) {
    sendingNow.value = false
    replyError.value = errorText(e, tr('Could not send it now'))
  }
}
// "/" at the start of the reply lists commands and skills. A New Chat lists everything its Claude Code offers and
// runs them as typed; elsewhere only skills, which the server words as a request to run the skill when it delivers
// the reply, because a hook message can't run a slash command itself.
const picker = useCommandPicker(reply, () => $fetch(`/api/sessions/${props.sessionId}/skills`), () => replyBox.value)
// Again when the chat starts or ends: a closed one's list lacks the commands Crewdeck runs itself.
watch([() => props.sessionId, deskLive], () => picker.reset())
// Claude Code lists its commands a moment after the chat starts: ask again on next use if it hadn't yet.
watch(() => picker.list.value, (l) => { if (l && !l.length && deskLive.value) setTimeout(() => picker.reset(), 3000) })
function onReplyKey(e: KeyboardEvent) {
  if (picker.onKey(e)) return replyBox.value?.focus()
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    // Ctrl+Enter in an empty box: the next-step card's first button, as in Claude Desktop.
    if ((e.ctrlKey || e.metaKey) && !reply.value.trim() && !files.value.length && nextActions.value.length) sendNow(nextActions.value[0]!)
    else sendReply()
  } else if (e.key.toLowerCase() === 'u' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
    e.preventDefault()
    fileInput.value?.click()
  } else if (e.key === 'Escape' && canInterrupt.value && s.value?.status !== 'needs_approval') {
    // Esc interrupts a New Chat's turn, as in Claude Code.
    e.preventDefault()
    interrupt()
  }
}
const canInterrupt = computed(() => deskLive.value && !!s.value?.stop && [...WORKING_STATUSES as string[], 'needs_approval'].includes(s.value.status))
function interrupt() {
  $fetch(`/api/sessions/${props.sessionId}/stop`, { method: 'POST' }).catch((err: any) => { replyError.value = errorText(err, tr('Could not stop')) })
}
const sendLabel = computed(() => !deskChat.value && s.value?.reply?.mode === 'queue' ? tr('Queue reply') : tr('Send'))

// The + menu. What opens something else waits until the menu is gone (afterPlus): the menu's closing would take the
// focus back and close it again.
const MENU_UI = { content: 'min-w-60 max-w-80 rounded-xl', itemDescription: 'whitespace-normal' }
let plusNext: (() => void) | null = null
function afterPlus(e: Event) {
  e.preventDefault()
  const next = plusNext
  plusNext = null
  next ? next() : replyBox.value?.focus()
}
const then = (f: () => void) => () => { plusNext = f }
// Claude Code can't add a folder to a running headless chat: its path goes into the message instead.
const folderAccess = useFolderAccess()
async function addFolder() {
  try {
    const p = await folderAccess.pick(s.value?.projectPath ?? undefined)
    if (p) reply.value = `${reply.value}${reply.value && !/\s$/.test(reply.value) ? ' ' : ''}"${p}" `
    replyBox.value?.focus()
  } catch (e: any) { replyError.value = errorText(e, tr('Could not open the folder dialog')) }
}
const plusItems = computed(() => [[
  { label: tr('Add files or photos'), icon: 'i-lucide-paperclip', kbds: [isMac ? '⌘' : 'Ctrl', 'U'], onSelect: () => fileInput.value?.click() },
  { label: tr('Add a folder path'), icon: 'i-lucide-folder-plus', onSelect: then(addFolder) },
  { label: deskChat.value ? tr('Slash commands') : tr('Skills'), icon: 'i-lucide-square-slash', kbds: ['/'], onSelect: then(openSkills) }
], ...(deskLive.value
  ? [[
      { label: tr('Plugins and MCP servers'), icon: 'i-lucide-plug', onSelect: then(() => mcp.value?.show()) },
      { label: tr('Permission mode ({mode})', { mode: modeLabel.value }), icon: 'i-lucide-shield', children: modeItems.value, ui: { content: MENU_UI.content } },
      { label: s.value?.desk?.remoteLost ? tr('Remote Control (disconnected)') : s.value?.desk?.remote ? tr('Remote Control (on)') : tr('Remote Control (off)'), icon: 'i-lucide-smartphone', onSelect: then(() => remote.value?.show()) }
    ]]
  : [])])
// + menu → Slash commands: same as typing "/" at the caret. A draft stays.
function openSkills() {
  picker.show()
  replyBox.value?.focus()
}

// Commands worth knowing, in the line above the message box; a click puts one in an empty box. Outside a New Chat a
// message can't run a command, so only the tips about the dashboard are left.
const tipsOn = useChatTips()
const tip = computed(() => (tipsOn.value && canReply.value ? tipAt(CHAT_TIPS.filter(t => !t.command || deskLive.value), props.sessionId, now.value) : null))
function useTip(t: ChatTip) {
  if (!reply.value.trim()) reply.value = `${t.command} `
  replyBox.value?.focus()
}

// Claude Code's spinner while the session works.
const SPIN = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢']
const spinI = ref(0)
const spinTimer = setInterval(() => { spinI.value = (spinI.value + 1) % SPIN.length }, 140)
onBeforeUnmount(() => clearInterval(spinTimer))
const { stop: stopReading } = useReadAloud()
watch(() => props.sessionId, stopReading)
onBeforeUnmount(stopReading)

async function dismiss() {
  await $fetch(`/api/sessions/${props.sessionId}/dismiss`, { method: 'POST' })
  load()
}

const subagents = computed(() => (s.value?.agents ?? []).filter(a => !a.isMain))
const subagentsLive = computed(() => subagents.value.filter(a => a.status === 'working' || a.status === 'needs_approval'))
// Running subagents first, then finished ones newest first.
const subagentsOrdered = computed(() => [...subagentsLive.value, ...subagents.value.filter(a => !subagentsLive.value.includes(a)).reverse()])
// "Jump to session": the server opens the IDE or a terminal on this machine (server/utils/open.ts).
const toast = useToast()
const stoppingTask = ref<string | null>(null)
async function stopTask(agentId: string) {
  stoppingTask.value = agentId
  try {
    await $fetch(`/api/desk/${props.sessionId}/stop-task`, { method: 'POST', body: { taskId: agentId } })
  } catch (e: any) {
    toast.add({ title: tr('Subagent not stopped'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  } finally { stoppingTask.value = null }
}
async function openOnHost(target: 'ide' | 'terminal' | 'resume') {
  try {
    const r = await $fetch<{ opened: string }>(`/api/sessions/${props.sessionId}/open`, { method: 'POST', body: { target } })
    toast.add({ title: tr('Opened in {name}', { name: r.opened }), icon: 'i-lucide-check', duration: 1800 })
  } catch (e: any) {
    toast.add({ title: tr('Not opened'), description: errorText(e), color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}
const jumpActions = computed(() => !s.value?.projectPath
  ? []
  : [[
      ...(s.value.source !== 'Desk' ? [{ label: tr('Open in IDE'), icon: 'i-lucide-external-link', onSelect: () => openOnHost('ide') }] : []),
      { label: tr('Open terminal here'), icon: 'i-lucide-square-terminal', onSelect: () => openOnHost('terminal') },
      ...(s.value.status === 'ended' && !s.value.desk?.alive ? [{ label: tr('Resume in terminal'), icon: 'i-lucide-history', onSelect: () => openOnHost('resume') }] : [])
    ]])
const newChat = useNewChat()
const pathActions = computed(() => s.value?.projectPath
  ? [
      { label: tr('Browse files'), icon: 'i-lucide-folder-tree', onSelect: () => codePanel.openFolder(s.value!.projectPath) },
      { label: tr('Memory files'), icon: 'i-lucide-brain', onSelect: () => memoryFiles.value?.show() },
      { label: tr('Copy path'), icon: 'i-lucide-folder-open', onSelect: () => copyText(s.value!.projectPath, tr('Path copied')) }
    ]
  : [])
// The folder button under the message box.
const folderItems = computed(() => [[{ label: tr('New chat here'), icon: 'i-lucide-square-pen', onSelect: () => { newChat.value = s.value!.projectPath } }], ...jumpActions.value, pathActions.value])
const canContinue = computed(() => !!s.value && !s.value.desk?.alive && ['ended', 'idle', 'unresponsive'].includes(s.value.status))
const moreActions = computed(() => [...jumpActions.value, [
  { label: tr('Rename'), icon: 'i-lucide-pencil', onSelect: () => startRename() },
  ...(canContinue.value ? [{ label: tr('Continue in New Chat'), icon: 'i-lucide-message-square-text', onSelect: () => continueSession(props.sessionId) }] : []),
  { label: tr('Copy resume command'), icon: 'i-lucide-terminal', onSelect: () => copyText(`claude --resume ${props.sessionId}`, tr('Resume command copied')) },
  { label: tr('Copy session ID'), icon: 'i-lucide-copy', onSelect: () => copyText(props.sessionId, tr('Session ID copied')) },
  ...pathActions.value
], ...(s.value && ['failed', 'unresponsive', 'your_turn'].includes(s.value.status) ? [[{ label: tr('Dismiss from Needs you'), icon: 'i-lucide-bell-off', onSelect: () => dismiss() }]] : [])])

const kindIcon = (k: string) => ({
  'session.started': 'i-lucide-power', 'session.ended': 'i-lucide-circle-stop', 'prompt.submitted': 'i-lucide-message-square-text',
  'tool.started': 'i-lucide-play', 'tool.finished': 'i-lucide-check', 'tool.failed': 'i-lucide-triangle-alert',
  'approval.requested': 'i-lucide-hand', 'agent.spawned': 'i-lucide-git-branch-plus', 'agent.finished': 'i-lucide-git-merge',
  'task.created': 'i-lucide-list-plus', 'task.completed': 'i-lucide-list-checks', 'turn.finished': 'i-lucide-check-check',
  'turn.failed': 'i-lucide-circle-x', compact: 'i-lucide-fold-vertical', notice: 'i-lucide-bell', 'notice.input': 'i-lucide-message-circle-question'
} as Record<string, string>)[k] ?? 'i-lucide-dot'
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
    <MemoryFiles v-if="s?.projectPath" ref="memoryFiles" :cwd="s.cwd || s.projectPath" />
    <DeskRewind v-if="deskChat" ref="rewinder" :session-id="sessionId" @done="rewound" />
    <SessionTabs :current="sessionId" />
    <header class="px-4 pt-3 pb-3 border-b obs-border space-y-1.5" :class="docked ? '' : 'bg-[var(--obs-surface)]'">
      <div class="flex items-baseline gap-2 text-xs text-muted min-w-0">
        <NuxtLink v-if="s" :to="{ path: '/project', query: { id: s.projectId } }" class="shrink-0 font-medium text-highlighted hover:underline" @click="emit('close')">{{ titleCase(s.projectName) }}</NuxtLink>
        <span v-if="s?.projectPath" class="font-mono text-[11px] text-dimmed truncate">{{ s.projectPath }}</span>
        <span v-if="worktreeBranch" class="shrink-0 inline-flex items-center gap-1 font-mono text-[11px] text-toned" :title="tr('Works in its own git worktree: {path}', { path: s?.cwd })"><UIcon name="i-lucide-git-branch" class="size-3" />{{ worktreeBranch }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <input
          v-if="renaming" ref="renameInput" v-model="renameText" maxlength="120" :aria-label="tr('Session name')" :placeholder="tr('Name (empty: Claude\'s own title)')"
          class="min-w-0 flex-1 max-w-full obs-page-title bg-transparent border-b border-[var(--obs-accent)] outline-none"
          @keydown.enter.prevent="saveRename" @keydown.esc.prevent="renaming = false" @blur="saveRename"
        >
        <h2 v-else class="min-w-0 max-w-full truncate obs-page-title cursor-text" :title="tr('Double-click to rename')" @dblclick="startRename">{{ s?.title || tr('Session') }}</h2>
        <span class="font-mono text-xs text-dimmed shrink-0">#{{ shortId(sessionId) }}</span>
        <StatusPill v-if="s" :status="s.status" :session="s" />
        <div class="ml-auto flex items-center gap-1.5 shrink-0">
          <UDropdownMenu :items="moreActions" :content="{ align: 'end' }">
            <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-ellipsis" :aria-label="tr('More actions')" />
          </UDropdownMenu>
          <UButton v-if="!docked" ref="closeBtn" size="sm" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="tr('Close inspector')" @click="emit('close')" />
        </div>
      </div>
      <div v-if="s" class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted tnum">
        <span v-if="sessionModelEffort(s)" class="rounded-md border obs-border bg-elevated px-1.5 py-0.5 text-[11px] text-toned">{{ sessionModelEffort(s) }}</span>
        <span v-if="s.source && s.source !== 'unknown'" class="rounded-md border obs-border px-1.5 py-0.5 text-[11px] text-muted">{{ sourceLabel(s.source) }}</span>
        <template v-if="s.permissionMode">
          <span :class="s.permissionMode === 'bypassPermissions' ? 'text-red-700 dark:text-red-400 font-semibold' : ''" :title="tr('Permission mode')">{{ s.permissionMode }}</span>
          <span aria-hidden="true">·</span>
        </template>
        <span :title="tr('Started {time}', { time: formatDateTime(s.startedAt) })">{{ formatDuration((s.endedAt ?? now) - s.startedAt) }}</span>
        <span aria-hidden="true">·</span>
        <span>{{ tr('{n} tokens', { n: formatTokens(totalTokens(s.tokens)) }) }}</span>
        <span aria-hidden="true">·</span>
        <span>{{ trn(s.toolCalls, '{n} tool call', '{n} tool calls') }}</span>
      </div>
    </header>

    <div v-if="error" class="p-6 text-sm text-red-600">{{ error }}</div>

    <div v-else class="flex-1 min-h-0 flex flex-col">
      <div class="px-2.5 border-b obs-border overflow-x-auto overflow-y-hidden" :class="docked ? '' : 'bg-[var(--obs-surface)]'">
        <div class="flex gap-1" role="tablist">
          <button
            v-for="t in tabs" :key="t.value" type="button" role="tab" :aria-selected="tab === t.value"
            class="h-[38px] px-2 text-[13px] inline-flex items-center gap-1.5 border-b-2 -mb-px whitespace-nowrap cursor-pointer"
            :class="tab === t.value ? 'border-[var(--obs-accent)] text-highlighted font-medium' : 'border-transparent text-muted hover:text-highlighted'"
            @click="tab = t.value"
          >
            {{ t.label }}
            <span v-if="t.value === 'tools' && detail" class="text-[11px] text-dimmed tnum">{{ detail.tools.length }}</span>
            <span v-if="t.value === 'files' && detail" class="text-[11px] text-dimmed tnum">{{ detail.files.length }}</span>
          </button>
        </div>
      </div>

      <!-- Overview goes edge to edge (its parts bring their own padding). -->
      <div ref="scroller" class="flex-1 overflow-y-auto @container" :class="tab === 'overview' && detail && s ? '' : 'p-4'">
        <div v-if="!detail || !s" class="space-y-3">
          <USkeleton class="h-24 w-full" /><USkeleton class="h-40 w-full" />
        </div>

        <!-- Overview -->
        <!-- Wide pane: conversation on the left, subagents and usage beside it. Narrow: stacked. -->
        <div v-else-if="tab === 'overview'" class="grid items-start" :class="sideOpen ? '@2xl:grid-cols-[minmax(0,1fr)_280px]' : ''">
          <!-- Fills the visible pane (taller content still grows it); the conversation scrolls inside. -->
          <section v-on="drop.on" class="relative px-3.5 py-3 flex flex-col gap-3 min-w-0 bg-[var(--obs-surface)] obs-border" :class="[sideOpen ? 'border-b @2xl:border-b-0 @2xl:border-r' : '', asking ? '' : 'min-h-min']" :style="chatH ? { height: chatH } : undefined">
            <div class="shrink-0 relative">
              <UButton
                :icon="sideOpen ? 'i-lucide-panel-right-close' : 'i-lucide-panel-right-open'" size="xs" color="neutral" variant="ghost" class="absolute -top-1 -right-1"
                :aria-label="sideOpen ? tr('Hide subagents, usage and activity') : tr('Show subagents, usage and activity')" :title="sideOpen ? tr('Hide subagents, usage and activity') : tr('Show subagents, usage and activity')"
                :aria-expanded="sideOpen" @click="sideOpen = !sideOpen"
              />
              <template v-if="promptInView">
                <div class="obs-label">{{ tr('Your prompt · {time}', { time: formatClock(promptInView.ts) }) }}</div>
                <button type="button" class="mt-1 pr-7 w-full text-left text-sm text-highlighted line-clamp-2 break-words hover:underline cursor-pointer" :title="tr('Scroll to this prompt')" @click="scrollChat('prompt')">{{ promptInView.text }}</button>
                <div class="mt-1 text-xs text-muted">{{ tr("What's on screen answers this prompt.") }} <button type="button" class="underline hover:text-highlighted cursor-pointer" @click="scrollChat('end')">{{ tr('Back to the current task') }}</button></div>
              </template>
              <template v-else>
                <div class="obs-label">{{ tr('Current task') }}</div>
                <p class="mt-1 pr-7 text-sm text-highlighted">{{ s.currentTask || '—' }}</p>
                <div v-if="s.taskProgress" class="mt-1 text-xs text-muted">{{ tr('{done} of {total} tasks done', { done: s.taskProgress.done, total: s.taskProgress.total }) }}</div>
              </template>
            </div>
            <div v-if="s.failureReason" class="shrink-0 rounded-lg bg-red-50 dark:bg-red-500/10 border border-red-300/60 p-3 text-xs text-red-700 dark:text-red-300">
              <span class="font-semibold">{{ tr('Failure:') }}</span> {{ formatFailureReason(s.failureReason) }}
            </div>
            <!-- Your messages, Claude's thinking, text and tool calls in order, oldest first (ChatLine.vue). -->
            <div v-if="!chatShown.length && (s.lastPrompt || s.lastMessage)" class="obs-label shrink-0">{{ tr('Last exchange') }}</div>
            <!-- contain:size: the chat takes the space left, not its content height, so it scrolls instead of growing the card. -->
            <div v-if="chatShown.length || s.lastPrompt || s.lastMessage || s.reply?.queued || pendingReply || waitingShown.length" class="relative flex-1 flex" :class="asking ? 'min-h-12' : 'min-h-40'">
            <ChatChapters :chapters="chapters" :current="chapterNow" :loaded="replyLoaded" @go="goChapter" @unpin="toggleChapter" />
            <div ref="chat" class="flex-1 min-w-0 overflow-y-auto -mx-1 px-1 [contain:size]" :class="bubbles ? 'space-y-4' : 'space-y-2.5'" @scroll.passive="onChatScroll">
            <template v-if="chatShown.length">
              <template v-for="b in chatBlocks" :key="b.key">
                <ToolGroup v-if="'tools' in b" :tools="b.tools" />
                <AnsweredQuestions v-else-if="b.entry.kind === 'tool' && b.entry.answers" :answers="b.entry.answers" />
                <div v-else-if="b.entry.kind === 'assistant' && finalKeys.has(b.entry.key)" class="group/reply" :data-reply="b.entry.key">
                  <ChatLine :entry="b.entry" />
                  <ChatActions
                    :entry-key="b.entry.key" :text="b.entry.text" :ts="b.entry.ts" :pinned="isChapter(b.entry.key)" :can-ask="deskLive" :forking="forking === b.entry.key"
                    @fork="forkAt(b.entry.key)" @pin="toggleChapter({ key: b.entry.key, title: chapterTitle(b.entry.text), ts: b.entry.ts })" @ask="askAside(b.entry.text)"
                  />
                </div>
                <ChatLine v-else :entry="b.entry" :live="b.entry.key === 'live'" :data-prompt="b.entry.kind === 'user' ? b.entry.key : undefined" :rewind="canRewind && b.entry.kind === 'user'" @rewind="rewinder?.show(b.entry.ts)" />
              </template>
              <NextStepCard v-if="nextStep && !pendingReply && !s.reply?.queued" :recap="nextStep.input?.recap" :ask="nextStep.input?.ask" :actions="nextActions" :can-send="canReply" :sending="sending" @pick="sendNow" />
            </template>
            <template v-else>
              <!-- Sessions from before the conversation was stored: the last prompt and reply only. -->
              <ChatLine v-if="s.lastPrompt" :entry="{ kind: 'user', key: 'p', ts: s.lastEventAt, text: s.lastPrompt, via: null, attachments: [] }" />
              <ChatLine v-if="s.lastMessage" :entry="{ kind: 'assistant', key: 'a', ts: s.lastEventAt, text: s.lastMessage }" />
            </template>
            <!-- Settings → Reply from the browser: the session's Stop hook waits for this and wakes Claude with it. -->
            <!-- Sent but not yet delivered to Claude: the bubble greyed; it turns normal once it is in the conversation. -->
            <div v-if="s.reply?.queued && s.reply.mode === 'now'" class="flex flex-col gap-1">
              <ChatLine :entry="{ kind: 'user', key: 'queued', ts: now, text: s.reply.queued, via: 'observer', attachments: s.reply.files ?? [] }" class="opacity-50" />
              <span class="text-[11px] text-dimmed" :class="bubbles ? 'text-right' : 'pl-5'">{{ tr('Sending…') }}<button type="button" class="ml-2 underline hover:text-highlighted" @click="takeBack(false)">{{ tr('Cancel') }}</button></span>
            </div>
            <div v-else-if="s.reply?.queued" :class="bubbles ? 'flex justify-end pl-10' : ''">
              <div class="rounded-lg border border-dashed obs-border px-3.5 py-2" :class="bubbles ? 'max-w-[85%]' : ''">
                <div class="flex items-center gap-1.5 text-[11px] text-muted">
                  <UIcon name="i-lucide-clock" class="size-3.5" />
                  <span>{{ tr("Queued · sends when Claude's turn ends") }}</span>
                  <button type="button" class="ml-1.5 inline-flex align-middle rounded p-1 hover:bg-elevated hover:text-highlighted" :aria-label="tr('Copy')" :title="tr('Copy')" @click="copyText(s.reply.queued)"><UIcon name="i-lucide-copy" class="size-3.5" /></button>
                  <button type="button" class="ml-0.5 inline-flex align-middle rounded p-1 hover:bg-elevated hover:text-highlighted" :disabled="takingBack" :aria-label="tr('Edit')" :title="tr('Edit')" @click="takeBack(true)"><UIcon name="i-lucide-pencil" class="size-3.5" /></button>
                  <button type="button" class="ml-0.5 inline-flex align-middle rounded p-1 hover:bg-elevated hover:text-highlighted" :disabled="takingBack" :aria-label="tr('Delete')" :title="tr('Delete')" @click="takeBack(false)"><UIcon name="i-lucide-trash-2" class="size-3.5" /></button>
                </div>
                <p class="mt-1 text-sm text-highlighted whitespace-pre-wrap">{{ s.reply.queued }}</p>
                <AttachmentList v-if="s.reply.files?.length" :files="s.reply.files" class="mt-1.5" />
              </div>
            </div>
            <div v-for="q in waitingShown" :key="q.key" class="flex flex-col gap-1">
              <ChatLine :entry="{ kind: 'user', key: q.key, ts: q.ts, text: q.text, via: 'observer', attachments: q.attachments }" class="opacity-50" />
              <span class="text-[11px] text-dimmed" :class="bubbles ? 'text-right' : 'pl-5'">{{ q.waits ? tr('Waiting · Claude reads it after the current step') : tr('Sending…') }}</span>
              <div v-if="q.waits && !('at' in q)" class="-mt-1 flex gap-0.5 text-dimmed" :class="bubbles ? 'justify-end' : 'pl-4'">
                <button
                  type="button" class="inline-flex align-middle rounded p-1 enabled:hover:bg-elevated enabled:hover:text-highlighted disabled:opacity-40" :disabled="!canSendNow || sendingNow" :aria-label="tr('Send now')"
                  :title="canSendNow ? tr('Send now: the running command goes on in the background, and Claude reads this at once') : tr('Send now works while Claude waits on a command. Otherwise it reads this after the current step.')" @click="sendWaiting"
                ><UIcon name="i-lucide-send" class="size-3.5" /></button>
                <button type="button" class="inline-flex align-middle rounded p-1 hover:bg-elevated hover:text-highlighted" :aria-label="tr('Copy')" :title="tr('Copy')" @click="copyText(q.text)"><UIcon name="i-lucide-copy" class="size-3.5" /></button>
                <button type="button" class="inline-flex align-middle rounded p-1 hover:bg-elevated hover:text-highlighted" :disabled="takingBack" :aria-label="tr('Edit')" :title="tr('Edit')" @click="takeBack(true, q.key)"><UIcon name="i-lucide-pencil" class="size-3.5" /></button>
                <button type="button" class="inline-flex align-middle rounded p-1 hover:bg-elevated hover:text-highlighted" :disabled="takingBack" :aria-label="tr('Delete')" :title="tr('Delete')" @click="takeBack(false, q.key)"><UIcon name="i-lucide-trash-2" class="size-3.5" /></button>
              </div>
            </div>
            <!-- Before the server confirms (also a reply added to a queue), or delivered but not yet in the reloaded conversation. -->
            <div v-if="pendingReply" class="flex flex-col gap-1">
              <ChatLine :entry="{ kind: 'user', key: 'pending', ts: now, text: pendingReply, via: 'observer', attachments: [] }" class="opacity-50" />
              <span class="text-[11px] text-dimmed" :class="bubbles ? 'text-right' : 'pl-5'">{{ tr('Sending…') }}<template v-if="pendingFiles.length"> · {{ pendingFiles.join(', ') }}</template></span>
            </div>
            </div>
            </div>
            <!-- /btw side questions: answered beside the work, never part of the conversation. -->
            <div v-if="s.desk?.btw?.length" class="shrink-0 w-full max-h-72 overflow-y-auto space-y-1.5">
              <div v-for="b in s.desk.btw" :key="b.id" class="rounded-lg border border-dashed obs-border bg-elevated px-3 py-2">
                <div class="flex items-start gap-2">
                  <span class="shrink-0 rounded bg-[var(--obs-accent-soft)] px-1.5 font-mono text-[11px] leading-5 text-highlighted">/btw</span>
                  <p class="min-w-0 flex-1 text-sm text-highlighted whitespace-pre-wrap break-words">{{ b.question }}</p>
                  <button type="button" class="shrink-0 text-dimmed hover:text-highlighted" :aria-label="tr('Dismiss')" :title="tr('Dismiss')" @click="dismissBtw(b.id)"><UIcon name="i-lucide-x" class="size-3.5" /></button>
                </div>
                <Markdown v-if="b.response" :text="b.response" class="mt-1.5 text-default" />
                <p v-else-if="b.error" class="mt-1 text-xs text-red-600 dark:text-red-400">{{ trServer(b.error) }}</p>
                <p v-else class="mt-1 flex items-center gap-1.5 text-xs text-dimmed"><span class="text-[var(--obs-accent)] motion-reduce:hidden" aria-hidden="true">{{ SPIN[spinI] }}</span>{{ tr('Answering beside the work…') }}</p>
              </div>
            </div>
            <!-- Claude waits for you: at the bottom, by the reply box, like Claude Code's own prompt. It shrinks to
                 the room there is and scrolls inside, so Submit is in view in a short window too. -->
            <div v-if="asking" :class="s.openApproval?.until ? 'min-h-60' : 'min-h-0'" class="shrink w-full max-h-[75%] flex flex-col rounded-xl border st-needs_approval st-ring overflow-hidden">
              <div class="shrink-0 px-3 py-2 st-needs_approval st-soft text-xs font-semibold flex items-center gap-1.5">
                <UIcon :name="s.openApproval?.toolName === 'AskUserQuestion' ? 'i-lucide-message-circle-question' : 'i-lucide-hand'" class="size-3.5" />
                {{ s.openApproval?.toolName === 'AskUserQuestion'
                  ? (s.openApproval?.until ? tr('Claude is asking you, here or in Claude Code') : tr('Claude is asking you in Claude Code'))
                  : (s.openApproval?.until ? tr('Waiting for your approval, here or in Claude Code') : tr('Waiting for your approval in Claude Code')) }}
              </div>
              <ApprovalPrompt v-if="s.openApproval" :approval="s.openApproval" class="p-3 min-h-0" />
              <code v-else class="block min-h-0 overflow-y-auto p-3 text-xs font-mono break-all">{{ s.statusDetail }}</code>
            </div>
            <!-- While Claude works, what it is doing. Outside the scrolling chat, with a fixed height even when empty:
                 inside it the line moved between your reply and the bottom and made the pinned chat jump. -->
            <div v-if="chatShown.length || s.lastPrompt || s.lastMessage || s.reply?.queued || pendingReply || waitingShown.length" class="shrink-0 w-full -my-1 h-6 flex items-center gap-2 text-xs text-dimmed">
              <span v-if="(WORKING_STATUSES as string[]).includes(s.status)" class="min-w-0 truncate flex items-center gap-1.5">
                <span class="w-3 text-center text-[var(--obs-accent)] motion-reduce:hidden" aria-hidden="true">{{ SPIN[spinI] }}</span>
                <span class="truncate text-muted">{{ sessionPhase(s, now) }}…</span>
                <span class="shrink-0 tnum">({{ formatDuration(now - s.statusSince) }}<template v-if="deskLive && s.stop"> · {{ tr('esc to interrupt') }}</template>)</span>
              </span>
              <span v-if="tip" class="ml-auto min-w-0 truncate" :class="(WORKING_STATUSES as string[]).includes(s.status) ? 'hidden @2xl:block' : ''" :title="tr('Tips can be switched off in Settings → General')">
                {{ tr('Tip:') }} <button v-if="tip.command" type="button" class="font-mono text-toned hover:text-highlighted hover:underline cursor-pointer" @click="useTip(tip)">{{ tip.command }}</button> {{ tip.text }}
              </span>
              <ContextGauge v-if="s.context && !canReply" :context="s.context" class="ml-auto" />
              <StopButton v-if="!deskLive" :session="s" :class="s.context && !canReply ? '' : 'ml-auto'" />
            </div>
            <!-- The message box, laid out like Claude Desktop's: + menu, text, one round button; below it folder and mode on
                 the left, model and context on the right. -->
            <div v-if="drop.over" class="pointer-events-none absolute inset-1 z-20 grid place-items-center rounded-md border-2 border-dashed border-[var(--obs-accent)] bg-[var(--ui-bg)]/85 text-sm font-medium text-highlighted">{{ tr('Drop files to attach them to your message') }}</div>
            <form v-if="canReply" class="relative shrink-0 w-full" @submit.prevent="sendReply">
              <CommandMenu
                v-if="picker.open.value" id="obs-skills" class="absolute inset-x-0 bottom-full mb-1 z-10" :matches="picker.matches.value" :index="picker.index.value" :loading="picker.loading.value"
                @pick="(n) => { picker.pick(n); replyBox?.focus() }" @hover="(i) => { picker.index.value = i }"
              />
              <DeskResume v-if="deskChat && s.projectId" ref="resumePicker" :project-id="s.projectId" :current="sessionId" @pick="(id) => continueSession(id, sessionId)" />
              <div class="relative rounded-2xl border obs-border bg-[var(--ui-bg-muted)] focus-within:border-[var(--ui-border-accented)] focus-within:ring-1 focus-within:ring-[var(--ui-border-accented)]">
                <template v-if="deskLive">
                  <DeskMcp ref="mcp" :session-id="sessionId" />
                  <DeskRemote ref="remote" :session-id="sessionId" :url="s.desk?.remote ?? null" :lost="s.desk?.remoteLost" />
                </template>
                <!-- What this chat is connected to, like the badges by Claude Code's input box in the IDE. -->
                <div v-if="deskLive && (s.desk?.remote || s.desk?.remoteLost || s.desk?.chrome)" class="flex flex-wrap items-center gap-1.5 px-3 pt-2">
                  <button
                    v-if="s.desk?.remote" type="button" class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium bg-[var(--obs-accent-soft)] text-highlighted ring-1 ring-[var(--obs-accent)]/50 hover:ring-[var(--obs-accent)]"
                    :title="tr('Remote Control is on: this chat is also in the Claude app and on claude.ai. Click for the link or to turn it off.')" @click="remote?.show()"
                  >
                    <span class="size-1.5 rounded-full bg-green-500 animate-pulse" aria-hidden="true" /><UIcon name="i-lucide-smartphone" class="size-3" />Remote Control
                  </button>
                  <button
                    v-else-if="s.desk?.remoteLost" type="button" class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium bg-amber-500/15 text-amber-800 dark:text-amber-300 ring-1 ring-amber-500/50 hover:ring-amber-500"
                    :title="tr('The Claude app can’t reach this chat. Click to connect it again.')" @click="remote?.show()"
                  >
                    <UIcon name="i-lucide-unplug" class="size-3" />{{ tr('Remote Control disconnected') }}
                  </button>
                  <span
                    v-if="s.desk?.chrome" class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium bg-elevated text-highlighted ring-1 ring-[var(--ui-border)]"
                    :title="tr('Claude in Chrome is connected: this chat can use your browser')"
                  >
                    <UIcon name="i-lucide-chrome" class="size-3" />Chrome
                  </span>
                </div>
                <AttachmentDrafts v-if="files.length" :files="files" class="px-3 pt-3" @remove="(i) => { files = files.filter((_, j) => j !== i) }" />
                <div class="flex items-end gap-1 p-1.5">
                  <input ref="fileInput" type="file" multiple class="hidden" @change="addFiles(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''">
                  <UDropdownMenu :items="plusItems" size="sm" :content="{ side: 'top', align: 'start', onCloseAutoFocus: afterPlus }" :ui="MENU_UI">
                    <UButton icon="i-lucide-plus" size="sm" color="neutral" variant="ghost" class="shrink-0 rounded-full" :aria-label="tr('Add files, commands and more')" :title="tr('Files, commands, permission mode and more')" />
                  </UDropdownMenu>
                  <label for="obs-reply" class="sr-only">{{ tr('Reply to Claude') }}</label>
                  <textarea id="obs-reply" ref="replyBox" v-model="reply" rows="1" :maxlength="deskChat ? 100000 : 8000" :placeholder="deskLive ? tr('Message Claude… (/ for commands and skills)') : deskChat ? tr('Message Claude to resume this chat…') : s.reply?.mode === 'queue' ? tr('Queue a reply for when Claude finishes… (/ for skills)') : tr('Reply to Claude… (/ for skills)')" role="combobox" :aria-expanded="picker.open.value" aria-controls="obs-skills" :aria-activedescendant="picker.matches.value.length ? `obs-skills-${picker.index.value}` : undefined" class="block flex-1 min-w-0 resize-none overflow-y-auto max-h-60 bg-transparent px-1.5 py-1.5 text-sm leading-5 text-highlighted placeholder:text-dimmed outline-none" @keydown="onReplyKey" @paste="onReplyPaste" />
                  <UButton
                    v-if="canInterrupt && !reply.trim() && !files.length" type="button" icon="i-lucide-square" size="sm" color="neutral" class="shrink-0 rounded-full"
                    :loading="s.stop === 'requested'" :aria-label="tr('Stop')" :title="tr('Stop what Claude is doing now (Esc); the chat stays open')" @click="interrupt"
                  />
                  <UButton v-else type="submit" icon="i-lucide-arrow-up" size="sm" class="shrink-0 rounded-full" :loading="sending" :disabled="!reply.trim() && !files.length" :aria-label="sendLabel" :title="tr('{label} (Enter) · Shift+Enter for a new line', { label: sendLabel })" />
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-x-0.5 px-1.5 pt-1 text-xs text-muted">
                <UDropdownMenu v-if="s.projectPath" :items="folderItems" size="sm" :content="{ side: 'top', align: 'start' }" :ui="MENU_UI">
                  <button type="button" class="obs-chat-chip" :title="s.cwd || s.projectPath"><UIcon name="i-lucide-folder" class="size-3.5 shrink-0" /><span class="max-w-40 truncate">{{ s.projectName }}</span></button>
                </UDropdownMenu>
                <UDropdownMenu v-if="deskLive" :items="modeItems" size="sm" :content="{ side: 'top', align: 'start' }" :ui="MENU_UI">
                  <button type="button" class="obs-chat-chip" :title="tr('Permission mode')" :aria-label="tr('Permission mode: {mode}', { mode: modeLabel })"><UIcon name="i-lucide-shield" class="size-3.5 shrink-0" />{{ modeLabel }}</button>
                </UDropdownMenu>
                <span v-else class="min-w-0 truncate px-1.5 text-[11px] text-dimmed">{{ deskChat ? tr('Chat closed · sending resumes it') : s.reply?.mode === 'queue' ? tr('Sends when Claude\'s turn ends') : s.reply?.until ? tr('Open {time} more', { time: formatDuration(s.reply.until - now) }) : '' }}</span>
                <span v-if="replyError || s.desk?.error" class="min-w-0 truncate px-1.5 text-[11px] text-red-600 dark:text-red-400" role="alert" :title="replyError || trServer(s.desk?.error ?? '') || undefined">{{ replyError || trServer(s.desk?.error ?? '') }}</span>
                <span class="ml-auto flex items-center gap-0.5">
                  <ModelMenu v-if="deskLive && s.desk" :desk="s.desk" @set="setDesk" />
                  <span v-else-if="sessionModelEffort(s)" class="px-1.5">{{ sessionModelEffort(s) }}</span>
                  <ContextGauge v-if="s.context" :context="s.context" :can-compact="!!deskChat && !(WORKING_STATUSES as string[]).includes(s.status)" @compact="compactNow" />
                </span>
              </div>
            </form>
          </section>

          <!-- Beside the chat (wide pane): one column as tall as the chat card, scrolling inside, so a long subagent
               list or feed never makes the pane taller than the chat. Stacked (narrow): plain height. -->
          <div v-if="sideOpen" class="space-y-4 min-w-0 p-3" :class="chatH ? '@2xl:h-[var(--side-h)] @2xl:overflow-y-auto @2xl:overscroll-contain' : ''" :style="chatH ? { '--side-h': chatH } : undefined">
            <section class="obs-card">
              <div class="obs-panel-head !min-h-10">
                <h3 class="obs-panel-title">{{ tr('Subagents') }}</h3>
                <span class="text-xs text-muted tnum">{{ subagents.length ? tr('{working} working of {total}', { working: subagentsLive.length, total: subagents.length }) : '0' }}</span>
              </div>
              <ul v-if="subagents.length" class="divide-y divide-[var(--ui-border-muted)]">
                <li v-for="a in subagentsOrdered" :key="a.id" :data-agent="a.id" class="px-3 py-2 obs-transition" :class="a.id === focusAgent ? 'bg-[var(--obs-accent-soft)]' : ''">
                  <div class="flex items-start gap-2 min-w-0">
                    <span class="mt-1.5 obs-dot shrink-0" :class="[agentMeta(a).dot, a.status === 'working' ? 'obs-pulse' : '']" aria-hidden="true" />
                    <div class="flex-1 min-w-0 flex flex-col gap-0.5">
                      <span class="text-[13px] font-medium truncate" :class="subagentsLive.includes(a) ? 'text-highlighted' : 'text-muted'">{{ titleCase(a.type) }}</span>
                      <p v-if="a.description" class="text-xs text-muted line-clamp-2">{{ a.description }}</p>
                      <p class="text-[11px] text-dimmed tnum truncate">
                        <span v-if="a.currentTool && subagentsLive.includes(a)" class="font-mono">{{ a.currentTool }} · </span>{{ tr('{n} tok', { n: formatTokens(totalTokens(a.tokens)) }) }} · {{ trn(a.toolCalls, '{n} tool', '{n} tools') }} · {{ formatDuration((a.endedAt ?? now) - a.startedAt) }}
                      </p>
                    </div>
                    <div class="shrink-0 flex flex-col items-end gap-1 text-[11px]">
                      <span class="rounded-md px-1.5 py-0.5 font-medium" :class="agentMeta(a).pill">{{ agentMeta(a).label }}</span>
                      <UButton v-if="deskLive && a.status === 'working'" size="xs" color="neutral" variant="ghost" icon="i-lucide-square" :label="tr('Stop')" :loading="stoppingTask === a.id" :title="tr('Stop only this subagent; the turn goes on')" @click="stopTask(a.id)" />
                      <span class="rounded-md border obs-border bg-elevated px-1.5 leading-4 text-toned whitespace-nowrap" :class="a.model || a.effort ? '' : 'invisible'">{{ modelEffortLabel(a.model, a.effort) ?? '–' }}</span>
                    </div>
                  </div>
                  <details v-if="a.finalMessage" class="mt-1 pl-4" :open="a.id === focusAgent">
                    <summary class="text-xs text-muted cursor-pointer hover:text-highlighted">{{ tr('Final report') }}</summary>
                    <p class="mt-1 text-xs whitespace-pre-wrap rounded-md bg-elevated p-2.5">{{ a.finalMessage }}</p>
                  </details>
                </li>
              </ul>
              <p v-else class="px-3 py-3 text-xs text-dimmed">{{ tr('No subagents in this session.') }}</p>
            </section>

            <section class="obs-card">
              <div class="obs-panel-head !min-h-10"><h3 class="obs-panel-title">{{ tr('Usage') }}</h3></div>
              <dl class="px-3 py-2 grid grid-cols-[1fr_auto] gap-y-1.5 text-[13px]">
                <dt class="text-muted">{{ tr('Tokens') }}</dt><dd class="text-right text-highlighted tnum" :title="s.tokens.asOf ? tr('as of {time}', { time: formatClock(s.tokens.asOf, true) }) : tr('not read yet')">{{ formatTokens(totalTokens(s.tokens)) }}</dd>
                <dt class="text-muted">{{ tr('Tool calls') }}</dt><dd class="text-right text-highlighted tnum">{{ s.toolCalls }}<span v-if="s.toolFailures" class="text-red-700 dark:text-red-400"> · {{ tr('{n} failed', { n: s.toolFailures }) }}</span></dd>
                <dt class="text-muted" :title="tr('Time in Needs approval and Your turn')">{{ tr('Waited for you') }}</dt><dd class="text-right text-highlighted tnum">{{ formatDuration(s.waitingMs) }}</dd>
              </dl>
              <details class="border-t border-[var(--ui-border-muted)]">
                <summary class="px-3 py-2 text-xs text-muted cursor-pointer hover:text-highlighted">{{ tr('Token breakdown') }}</summary>
                <dl class="px-3 pb-2 grid grid-cols-[1fr_auto] gap-y-1 text-xs">
                  <template v-for="r in tokenRows" :key="r.label"><dt class="text-muted">{{ r.label }}</dt><dd class="text-right tnum">{{ formatNumber(r.value) }}</dd></template>
                  <template v-if="detail.usageByModel.length > 1">
                    <template v-for="m in detail.usageByModel" :key="m.model ?? 'x'"><dt class="text-dimmed">{{ modelLabel(m.model) }}</dt><dd class="text-right text-dimmed tnum">{{ formatTokens(m.input + m.output + m.cacheRead + m.cacheWrite) }}</dd></template>
                  </template>
                </dl>
              </details>
            </section>

            <ActivityFeed :events="activity" :show-project="false" compact />
          </div>
        </div>

        <!-- Timeline -->
        <div v-else-if="tab === 'timeline'">
          <div class="flex items-center justify-between mb-3">
            <p class="text-xs text-muted">{{ tr('Reconstructed from recorded events, newest first.') }}</p>
            <USwitch v-model="hideTools" :label="tr('Hide individual tool calls')" size="sm" />
          </div>
          <ol class="relative border-l obs-border ml-3 space-y-0.5">
            <li v-for="e in timeline" :key="e.id" class="ml-5 py-1.5">
              <span class="absolute -left-3 mt-0.5 size-6 rounded-full bg-[var(--ui-bg)] border obs-border flex items-center justify-center">
                <UIcon :name="kindIcon(e.kind)" class="size-3" :class="e.tone === 'bad' ? 'text-red-500' : e.tone === 'warn' ? 'text-amber-500' : e.tone === 'good' ? 'text-green-600' : 'text-muted'" />
              </span>
              <div class="flex items-baseline gap-2 text-xs">
                <span class="tnum text-dimmed w-16 shrink-0">{{ formatClock(e.ts, true) }}</span>
                <span class="text-muted shrink-0">{{ agentName(e.agent_id) }}</span>
              </div>
              <div class="text-sm break-words" :class="e.tone === 'bad' ? 'text-red-600 dark:text-red-400' : 'text-highlighted'">{{ trServer(e.summary) }}</div>
            </li>
          </ol>
        </div>

        <!-- Tool calls -->
        <div v-else-if="tab === 'tools'" class="obs-card overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="text-xs text-muted text-left">
              <tr class="border-b obs-border">
                <th class="px-3 py-2 font-medium">{{ tr('Time') }}</th><th class="px-3 py-2 font-medium">{{ tr('Agent') }}</th><th class="px-3 py-2 font-medium">{{ tr('Tool') }}</th>
                <th class="px-3 py-2 font-medium">{{ tr('Input') }}</th><th class="px-3 py-2 font-medium text-right">{{ tr('Duration') }}</th><th class="px-3 py-2 font-medium">{{ tr('Result') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in detail.tools" :key="t.id" class="border-b obs-border last:border-0 align-top">
                <td class="px-3 py-2 tnum text-xs text-dimmed whitespace-nowrap">{{ formatClock(t.started_at, true) }}</td>
                <td class="px-3 py-2 text-xs text-muted whitespace-nowrap">{{ agentName(t.agent_id) }}</td>
                <td class="px-3 py-2 font-medium text-highlighted whitespace-nowrap">{{ t.tool_name }}</td>
                <td class="px-3 py-2 font-mono text-xs text-muted max-w-[340px]"><span class="line-clamp-2 break-all" :title="t.input_summary ?? ''">{{ t.input_summary }}</span></td>
                <td class="px-3 py-2 text-right tnum text-xs whitespace-nowrap">{{ t.ended_at ? formatDuration(t.duration_ms ?? (t.ended_at - t.started_at)) : formatDuration(now - t.started_at) }}</td>
                <td class="px-3 py-2 text-xs whitespace-nowrap">
                  <span v-if="!t.ended_at" class="st-running_tool st-ink inline-flex items-center gap-1"><UIcon name="i-lucide-loader" class="size-3 obs-pulse" />{{ tr('running') }}</span>
                  <span v-else-if="t.ok === 0" class="text-red-600 dark:text-red-400 inline-flex items-center gap-1" :title="t.error ?? ''"><UIcon name="i-lucide-x" class="size-3" />{{ tr('failed') }}</span>
                  <span v-else-if="t.ok === 1" class="text-green-700 dark:text-green-400 inline-flex items-center gap-1"><UIcon name="i-lucide-check" class="size-3" />{{ tr('ok') }}</span>
                  <span v-else class="text-dimmed">{{ tr('closed') }}</span>
                </td>
              </tr>
              <tr v-if="!detail.tools.length"><td colspan="6" class="px-3 py-8 text-center text-muted">{{ tr('No tool calls yet.') }}</td></tr>
            </tbody>
          </table>
        </div>

        <!-- Tasks -->
        <div v-else-if="tab === 'tasks'" class="obs-card">
          <ul v-if="detail.tasks.length" class="divide-y divide-[var(--obs-border)]">
            <li v-for="t in detail.tasks" :key="t.id" class="flex items-center gap-3 px-4 py-2.5 text-sm">
              <UIcon :name="t.status === 'completed' ? 'i-lucide-circle-check' : t.status === 'in_progress' ? 'i-lucide-circle-dot' : 'i-lucide-circle'" class="size-4 shrink-0" :class="t.status === 'completed' ? 'text-green-600' : t.status === 'in_progress' ? 'text-[var(--obs-accent-mid)] obs-pulse' : 'text-dimmed'" />
              <span :class="t.status === 'completed' ? 'text-muted line-through' : 'text-highlighted'">{{ t.title }}</span>
              <span v-if="t.status === 'in_progress'" class="ml-auto text-[11px] text-[var(--obs-accent-ink)] font-medium">{{ tr('in progress') }}</span>
            </li>
          </ul>
          <p v-else class="p-8 text-center text-sm text-muted">{{ tr("Claude hasn't made a task list in this session.") }}</p>
        </div>

        <!-- Files -->
        <div v-else-if="tab === 'files'" class="obs-card">
          <ul v-if="detail.files.length" class="divide-y divide-[var(--obs-border)]">
            <li v-for="f in detail.files" :key="f.path" class="flex items-center gap-3 px-4 py-2.5 text-sm group">
              <UIcon :name="f.tool === 'Write' ? 'i-lucide-file-plus' : 'i-lucide-file-pen'" class="size-4 text-muted shrink-0" />
              <span class="font-mono text-xs text-highlighted break-all flex-1">{{ f.path }}</span>
              <span class="text-[11px] text-dimmed tnum whitespace-nowrap">{{ f.edits }}× · {{ formatClock(f.ts) }}</span>
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-copy" :aria-label="tr('Copy path')" @click="copyText(f.path, tr('Path copied'))" />
            </li>
          </ul>
          <p v-else class="p-8 text-center text-sm text-muted">{{ tr('No files changed yet.') }}</p>
        </div>

        <!-- Raw -->
        <div v-else-if="tab === 'raw'" class="space-y-1.5">
          <p class="text-xs text-muted mb-2">{{ tr('Hook payloads as stored, kept for {n} days. Secrets are masked and file contents are replaced by their size.', { n: RAW_DAYS }) }}</p>
          <div v-for="e in detail.timeline" :key="e.id" class="obs-card">
            <button type="button" class="w-full flex items-center gap-3 px-3 py-2 text-left text-xs" :aria-expanded="e.id in openRaw" @click="toggleRaw(e.id)">
              <UIcon :name="e.id in openRaw ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="size-3.5 text-muted" />
              <span class="tnum text-dimmed">{{ formatClock(e.ts, true) }}</span>
              <span class="font-mono text-highlighted">{{ e.kind }}</span>
              <span class="truncate text-muted">{{ e.summary }}</span>
            </button>
            <pre v-if="e.id in openRaw" class="px-3 pb-3 text-[11px] leading-relaxed font-mono overflow-x-auto text-muted">{{ openRaw[e.id] }}</pre>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
