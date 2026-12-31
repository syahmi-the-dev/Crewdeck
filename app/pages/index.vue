<script setup lang="ts">
import type { SessionStatus, SessionView } from '#shared/types'
import { totalTokens, WORKING_STATUSES } from '#shared/types'

useHead({ title: `${tr('Live overview')} · Crewdeck` })

const live = useLive()
const now = useNow()
const route = useRoute()
const router = useRouter()
const { current: inspected, open } = useInspector()
const { pins, isPinned } = usePins()

// Filters live in the URL so they survive moving between pages. The search box is in the navbar (?q=).
const q = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '')
const setQ = (patch: Record<string, string | undefined>) => router.replace({ query: { ...route.query, ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v || undefined])) } })

const search = computed(() => q('q'))
// Crew is the default view (no ?view= in the URL); List is ?view=list, Office ?view=office.
const view = computed({ get: () => (q('view') === 'list' ? 'list' : q('view') === 'office' ? 'office' : 'crew'), set: v => setQ({ view: v === 'crew' ? undefined : v }) })
const groupBy = computed({ get: () => q('group') || 'state', set: v => setQ({ group: v === 'state' ? undefined : v }) })
const sortBy = computed({ get: () => q('sort') || 'activity', set: v => setQ({ sort: v === 'activity' ? undefined : v }) })
const statusFilter = computed<string[]>({ get: () => q('status') ? q('status').split(',') : [], set: v => setQ({ status: v.join(',') }) })
const projectFilter = computed({ get: () => q('project') || 'all', set: v => setQ({ project: v === 'all' ? undefined : v }) })
const showIdle = ref(false)
// A state tab or status filter leaves idle sessions out: switching them on goes back to All, so the switch always works.
const idleShown = computed({ get: () => showIdle.value && !statusFilter.value.length, set: (v) => { showIdle.value = v; if (v) statusFilter.value = [] } })

// A new chat fires SessionStart seconds before its first prompt: keep the card back until the prompt (or a title) arrives, at most 10 s.
const all = computed(() => Object.values(live.value.sessions).filter(s => s.lastPrompt || s.title || s.currentTask || now.value + (live.value.serverOffset ?? 0) - s.startedAt > 10_000))
const projects = computed(() => {
  const m = new Map<string, string>()
  for (const s of all.value) m.set(s.projectId, titleCase(s.projectName))
  return [...m].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))
})

const popoverFilters = computed(() => Number(projectFilter.value !== 'all') + Number(groupBy.value !== 'state') + Number(sortBy.value !== 'activity') + Number(showIdle.value))
const filtersActive = computed(() => !!(search.value || statusFilter.value.length || projectFilter.value !== 'all'))
function resetFilters() {
  setQ({ q: undefined, status: undefined, project: undefined, group: undefined, sort: undefined })
  showIdle.value = false
}

// Office desks: a session hidden by a filter keeps its desk while it is on the board. Idle and ended ones give theirs
// up (unless pinned), or a long day would push newcomers to ever higher floors.
const boardIds = computed(() => all.value.filter(s => !(s.status === 'idle' || s.status === 'ended') || isPinned(s.id)).map(s => s.id))
const matchesExceptStatus = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return all.value.filter((s) => {
    if (projectFilter.value !== 'all' && s.projectId !== projectFilter.value) return false
    if (needle) {
      const hay = [s.projectName, s.projectPath, s.id, s.title, s.currentTask, s.lastPrompt, s.model, ...s.agents.map(a => `${a.type} ${a.description ?? ''}`)].join(' ').toLowerCase()
      if (!hay.includes(needle)) return false
    }
    return true
  })
})
const filtered = computed(() => matchesExceptStatus.value.filter(s => !statusFilter.value.length || statusFilter.value.includes(s.status)))

const sorter = computed(() => {
  switch (sortBy.value) {
    case 'duration': return (a: SessionView, b: SessionView) => (b.endedAt ?? now.value) - b.startedAt - ((a.endedAt ?? now.value) - a.startedAt)
    case 'tokens': return (a: SessionView, b: SessionView) => totalTokens(b.tokens) - totalTokens(a.tokens)
    case 'status': return (a: SessionView, b: SessionView) => SESSION_STATUS[a.status].rank - SESSION_STATUS[b.status].rank || b.lastEventAt - a.lastEventAt
    default: return (a: SessionView, b: SessionView) => b.lastEventAt - a.lastEventAt
  }
})

// Live updates must not move a row the user is watching: an active one (working, or an event in
// the last SETTLE_MS) keeps its slot; quiet ones and newcomers settle into sorted order around it.
// Picking another sort or grouping re-sorts everything once.
const SETTLE_MS = 3 * 60_000
let prevIds: string[] = []
let prevGroups: string[] = []
let prevFor = ''
const isActive = (s: SessionView) => (WORKING_STATUSES as string[]).includes(s.status) || now.value - s.lastEventAt < SETTLE_MS

const isQuiet = (s: SessionView) => s.status === 'idle' || s.status === 'ended'
// Background task updates (Monitor, task notifications) end and restart a turn every few seconds: a Your turn younger
// than 3 s stays in Working, so the card doesn't bounce between groups. The status pill still shows it at once.
const shownBucket = (s: SessionView) => s.status === 'your_turn' && now.value + (live.value.serverOffset ?? 0) - s.statusSince < 3000 ? 'working' : sessionBucket(s)
const visible = computed(() => {
  if (prevFor !== `${sortBy.value}|${groupBy.value}`) {
    prevIds = []
    prevGroups = []
    prevFor = `${sortBy.value}|${groupBy.value}`
  }
  const sorted = filtered.value.filter(s => showIdle.value || statusFilter.value.length || !isQuiet(s) || isPinned(s.id)).sort(sorter.value)
  const list = stableOrder(sorted, s => s.id, isActive, prevIds)
  prevIds = list.map(s => s.id)
  return list
})
const quietCount = computed(() => matchesExceptStatus.value.filter(isQuiet).length)
// Without a status filter only idle sessions are left out.
const hiddenCount = computed(() => matchesExceptStatus.value.length - visible.value.length)
const hiddenText = computed(() => statusFilter.value.length
  ? trn(hiddenCount.value, '{n} session hidden by the status filter.', '{n} sessions hidden by the status filter.')
  : tr('{n} idle sessions hidden.', { n: hiddenCount.value }))

type Group = { key: string, title: string, projectId?: string, color?: string | null, items: SessionView[] }
// Pinned sessions lead the board (first in Crew, their own group on top of the List), in pin order.
const groups = computed<Group[]>(() => {
  const pinned = pins.value.map(id => visible.value.find(s => s.id === id)).filter((s): s is SessionView => !!s)
  return pinned.length ? [{ key: 'pinned', title: tr('Pinned'), items: pinned }, ...unpinnedGroups.value] : unpinnedGroups.value
})
const unpinnedGroups = computed(() => {
  const m = new Map<string, Group>()
  for (const s of visible.value) {
    if (isPinned(s.id)) continue
    let key: string, title: string
    if (groupBy.value === 'state') { const b = BUCKETS.find(x => x.key === shownBucket(s))!; key = b.key; title = b.label }
    else if (groupBy.value === 'status') { key = s.status; title = SESSION_STATUS[s.status].label }
    else if (groupBy.value === 'source') { key = s.source; title = s.source === 'unknown' ? tr('Unknown source') : sourceLabel(s.source) }
    else if (groupBy.value === 'none') { key = 'all'; title = tr('All sessions') }
    else { key = s.projectId; title = titleCase(s.projectName) }
    if (!m.has(key)) m.set(key, { key, title, projectId: groupBy.value === 'project' ? s.projectId : undefined, color: groupBy.value === 'project' ? s.projectColor : undefined, items: [] })
    m.get(key)!.items.push(s)
  }
  const list = [...m.values()]
  // State and status groups have a fixed order: what needs you is always on top.
  if (groupBy.value === 'state') {
    for (const g of list) if (g.key === 'needs') g.items.sort((a, b) => SESSION_STATUS[a.status].rank - SESSION_STATUS[b.status].rank || a.statusSince - b.statusSince)
    return list.sort((a, b) => BUCKETS.findIndex(x => x.key === a.key) - BUCKETS.findIndex(x => x.key === b.key))
  }
  if (groupBy.value === 'status') return list.sort((a, b) => SESSION_STATUS[a.key as SessionStatus].rank - SESSION_STATUS[b.key as SessionStatus].rank)
  // Otherwise a group with an active row keeps its place.
  list.sort((a, b) => Math.max(...b.items.map(s => s.lastEventAt)) - Math.max(...a.items.map(s => s.lastEventAt)))
  const ordered = stableOrder(list, g => g.key, g => g.items.some(isActive), prevGroups)
  prevGroups = ordered.map(g => g.key)
  return ordered
})

// The four "now" numbers double as filters.
const tabs = computed(() => {
  const count = (statuses: string[]) => matchesExceptStatus.value.filter(s => statuses.includes(s.status)).length
  const bucket = (key: string) => BUCKETS.find(b => b.key === key)!.statuses
  return [
    { key: 'all', label: tr('All'), statuses: [] as string[], n: matchesExceptStatus.value.filter(s => !isQuiet(s)).length, warn: false },
    { key: 'working', label: tr('Working'), statuses: bucket('working'), n: count(bucket('working')), warn: false },
    { key: 'needs', label: tr('Needs you'), statuses: bucket('needs'), n: count(bucket('needs')), warn: true },
    { key: 'problem', label: tr('Failed or stuck'), statuses: bucket('problem'), n: count(bucket('problem')), warn: true }
  ]
})
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x))
const isTab = (statuses: string[]) => sameSet(statuses, statusFilter.value)
const agentsWorking = computed(() => all.value.reduce((n, s) => n + s.agents.filter(a => !a.isMain && a.status === 'working').length, 0))

const statusOptions = STATUS_ORDER.map(s => ({ value: s, label: SESSION_STATUS[s].label }))
const groupOptions = [{ value: 'state', label: tr('State') }, { value: 'project', label: tr('Project') }, { value: 'status', label: tr('Status') }, { value: 'source', label: tr('Source') }, { value: 'none', label: tr('No grouping') }]
const sortOptions = [{ value: 'activity', label: tr('Latest activity') }, { value: 'status', label: tr('Status') }, { value: 'duration', label: tr('Duration') }, { value: 'tokens', label: tr('Tokens') }]

// Per-browser panel state: live activity and the daily totals strip.
const stored = (k: string, d: boolean) => (import.meta.client ? (localStorage.getItem(k) ?? (d ? 'open' : 'closed')) === 'open' : d)
const feedOpen = ref(stored('observer:feed', true))
watch(feedOpen, v => localStorage.setItem('observer:feed', v ? 'open' : 'closed'))
const todayOpen = ref(stored('observer:today', false))
watch(todayOpen, v => localStorage.setItem('observer:today', v ? 'open' : 'closed'))

// List view on a wide screen shows the selected session in its own pane (no slide-over). With nothing
// picked, the first row shows; that default stays put until its session leaves the board.
const wide = useMinWidth(1024)
const docked = useInspectorDocked()
watchEffect(() => { docked.value = wide.value && view.value === 'list' })
onBeforeUnmount(() => { docked.value = false })
const fallback = ref<string | null>(null)
watchEffect(() => {
  if (inspected.value) return
  if (fallback.value && visible.value.some(s => s.id === fallback.value)) return
  fallback.value = groups.value[0]?.items[0]?.id ?? null
})
const selectedId = computed(() => inspected.value ?? fallback.value)
// Code panel from the toolbar: its tree starts in the active session's folder (the one last opened).
const codePanel = useCodePanel()
const activeSession = useActiveSession()
const activePath = computed(() => (activeSession.value ? live.value.sessions[activeSession.value]?.projectPath : null) || null)
const codeTitle = computed(() => (codePanel.state.value.open ? tr('Close the code panel') : activePath.value ? tr('Open the code panel in {path}', { path: activePath.value }) : tr('Open the code panel (open a session to browse its folder)')))
const toggleCode = () => toggleCodePanel(activePath.value)
const gallery = useGalleryPanel()
const hotkeys = useHotkeys()

// Crew shows the same order as the list: what needs you first.
const ordered = computed(() => groups.value.flatMap(g => g.items))

// Keyboard triage (j/k, Enter/o, r, a/d, ?): the shown sessions that need you, in attention-queue order
// (needs approval, failed, unresponsive, your turn; longest waiting first).
const queue = computed(() => visible.value.filter(isAttention).sort((a, b) => SESSION_STATUS[a.status].rank - SESSION_STATUS[b.status].rank || a.statusSince - b.statusSince))
const { highlight, helpOpen, announce } = useTriage(queue, computed(() => live.value.loaded))
</script>

<template>
  <div class="flex flex-col lg:h-[calc(100vh-3rem)]">
    <!-- Toolbar -->
    <!-- Wide: panels left, state tabs centred, view and filters right. Narrow: one wrapping row. -->
    <div class="shrink-0 flex flex-wrap lg:grid lg:grid-cols-[1fr_auto_1fr] items-center gap-2 min-h-11 px-4 py-1.5 border-b obs-border">
      <div class="flex items-center gap-1 -ml-1">
        <UButton
          size="sm" color="neutral" :variant="codePanel.state.value.open ? 'soft' : 'ghost'" icon="i-lucide-file-code-2"
          :aria-pressed="codePanel.state.value.open" :title="`${codeTitle} (${formatCombo(hotkeys.codePanel)})`" :aria-label="tr('Code panel')" @click="toggleCode"
        >{{ tr('Code') }}</UButton>
        <UButton
          size="sm" color="neutral" :variant="gallery.state.value.open ? 'soft' : 'ghost'" icon="i-lucide-images"
          :aria-pressed="gallery.state.value.open" :title="tr('Gallery: designs, images and documents Claude made ({keys})', { keys: formatCombo(hotkeys.gallery) })" :aria-label="tr('Gallery')" @click="gallery.toggle()"
        >{{ tr('Gallery') }}</UButton>
      </div>
      <div class="flex items-center gap-0.5 lg:justify-self-center" role="tablist" :aria-label="tr('Filter by state')">
        <button
          v-for="t in tabs" :key="t.key" type="button" role="tab" :aria-selected="isTab(t.statuses)"
          class="h-[30px] px-2.5 rounded-md border text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
          :class="isTab(t.statuses) ? 'border-[var(--ui-border-accented)] bg-elevated text-highlighted font-medium' : 'border-transparent text-muted hover:text-highlighted'"
          :title="t.key === 'working' && agentsWorking ? tr('+{n} subagents working', { n: agentsWorking }) : undefined"
          @click="statusFilter = t.statuses"
        >
          {{ t.label }}
          <span class="tnum" :class="t.warn && t.n ? 'st-needs_approval st-ink font-semibold' : 'text-dimmed'">{{ t.n }}</span>
        </button>
      </div>

      <div class="ml-auto lg:ml-0 lg:justify-self-end flex flex-wrap items-center gap-2">
        <span v-if="search" class="text-xs text-muted">{{ tr('Search: “{search}”', { search }) }}</span>
        <UButton v-if="filtersActive" size="xs" color="neutral" variant="ghost" icon="i-lucide-filter-x" @click="resetFilters">{{ tr('Reset') }}</UButton>

        <div class="obs-seg" role="radiogroup" :aria-label="tr('View')">
          <button type="button" role="radio" :aria-checked="view === 'crew'" class="cursor-pointer" @click="view = 'crew'">{{ tr('Crew') }}</button>
          <button type="button" role="radio" :aria-checked="view === 'office'" class="cursor-pointer" @click="view = 'office'">{{ tr('Office') }}</button>
          <button type="button" role="radio" :aria-checked="view === 'list'" class="cursor-pointer" @click="view = 'list'">{{ tr('List') }}</button>
        </div>

        <UPopover :content="{ align: 'end' }">
          <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-list-filter">
            {{ tr('Filter') }}<span v-if="popoverFilters" class="ml-0.5 min-w-4 h-4 px-1 rounded-sm bg-elevated text-[11px] leading-4 tnum">{{ popoverFilters }}</span>
          </UButton>
          <template #content>
            <div class="w-72 p-3 space-y-3 text-[13px]">
              <label class="flex items-center justify-between gap-3 text-muted">{{ tr('Group by') }}
                <USelect v-model="groupBy" :items="groupOptions" size="sm" class="w-40" />
              </label>
              <label class="flex items-center justify-between gap-3 text-muted">{{ tr('Sort') }}
                <USelect v-model="sortBy" :items="sortOptions" size="sm" class="w-40" />
              </label>
              <label class="flex items-center justify-between gap-3 text-muted">{{ tr('Project') }}
                <USelect v-model="projectFilter" :items="[{ value: 'all', label: tr('All projects') }, ...projects]" size="sm" class="w-40" />
              </label>
              <label class="flex items-center justify-between gap-3 text-muted">{{ tr('Status') }}
                <USelectMenu v-model="statusFilter" :items="statusOptions" value-key="value" multiple size="sm" :placeholder="tr('Any status')" class="w-40" :search-input="false" />
              </label>
              <div class="pt-3 border-t obs-border flex items-center justify-between gap-3">
                <span class="text-muted">{{ tr('Show idle sessions') }}<span v-if="quietCount" class="text-dimmed tnum"> · {{ quietCount }}</span></span>
                <USwitch v-model="idleShown" size="sm" :aria-label="tr('Show idle sessions')" />
              </div>
            </div>
          </template>
        </UPopover>

        <UButton size="sm" color="neutral" :variant="todayOpen ? 'soft' : 'outline'" :trailing-icon="todayOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" :aria-expanded="todayOpen" @click="todayOpen = !todayOpen">{{ tr('Today') }}</UButton>
        <TriageHelp v-model:open="helpOpen" />
      </div>
    </div>
    <p class="sr-only" aria-live="polite">{{ announce }}</p>

    <!-- Daily totals, hidden until asked for -->
    <div v-if="todayOpen" class="shrink-0 flex flex-wrap items-baseline gap-x-8 gap-y-1 px-4 py-2.5 border-b obs-border bg-[var(--obs-surface)] text-[13px]">
      <span class="obs-label">{{ tr('Today') }}</span>
      <span><strong class="font-semibold text-highlighted tnum">{{ formatNumber(live.today.turns) }}</strong> <span class="text-muted">{{ tr('turns completed') }}<template v-if="live.today.failures"> · {{ tr('{n} failed', { n: live.today.failures }) }}</template></span></span>
      <span><strong class="font-semibold text-highlighted tnum">{{ formatTokens(live.today.tokens) }}</strong> <span class="text-muted">{{ tr('tokens, incl. cache reads') }}</span></span>
      <span><strong class="font-semibold text-highlighted tnum">{{ live.today.sessions }}</strong> <span class="text-muted">{{ tr('sessions active') }}</span></span>
      <NuxtLink to="/analytics" class="ml-auto text-xs text-muted hover:text-highlighted underline">{{ tr('Open analytics') }}</NuxtLink>
    </div>

    <div v-if="!live.loaded" class="p-4 grid gap-3 lg:grid-cols-[380px_1fr]"><div class="space-y-2"><USkeleton v-for="i in 5" :key="i" class="h-[84px]" /></div><USkeleton class="hidden lg:block h-96" /></div>

    <div v-else-if="!all.length" class="p-4 sm:p-6 max-w-[1100px] w-full mx-auto"><EmptyState /></div>

    <div v-else class="flex-1 min-h-0 flex flex-col lg:flex-row">
      <!-- Crew: every session and its subagents at once. Office: the same sessions at desks in a 3D room. -->
      <div v-if="view !== 'list'" class="flex-1 min-w-0 lg:overflow-y-auto p-4">
        <OfficeView v-if="view === 'office' && visible.length" :sessions="ordered" :on-board="boardIds" :highlight-id="highlight" />
        <CrewView v-else-if="visible.length" :sessions="ordered" :highlight-id="highlight" />
        <p v-else class="obs-card p-10 text-center text-sm text-muted">{{ tr('No sessions match.') }} <button type="button" class="underline cursor-pointer" @click="resetFilters(); showIdle = true">{{ tr('Show everything') }}</button></p>
        <p v-if="hiddenCount" class="mt-4 text-xs text-dimmed">{{ hiddenText }} <button type="button" class="underline text-muted hover:text-highlighted cursor-pointer" @click="idleShown = true">{{ tr('Show') }}</button></p>
      </div>

      <!-- List + detail -->
      <template v-else>
        <section class="lg:w-[380px] shrink-0 lg:border-r obs-border lg:overflow-y-auto" :aria-label="tr('Sessions')">
          <div v-for="g in groups" :key="g.key">
            <div class="lg:sticky top-0 z-[1] flex items-center gap-2 h-[30px] px-3 bg-[var(--obs-surface)] border-b border-[var(--ui-border-muted)] obs-label">
              <UIcon v-if="g.key === 'pinned'" name="i-lucide-pin" class="size-3.5 shrink-0" />
              <span v-if="g.color" class="size-2.5 shrink-0 rounded-sm" :style="{ backgroundColor: g.color }" aria-hidden="true" />
              <NuxtLink v-if="g.projectId" :to="{ path: '/project', query: { id: g.projectId } }" class="hover:underline truncate">{{ g.title }}</NuxtLink>
              <span v-else class="truncate">{{ g.title }}</span>
              <span class="tnum">{{ g.items.length }}</span>
            </div>
            <SessionRow v-for="s in g.items" :key="s.id" :session="s" :selected="docked && s.id === selectedId" :highlighted="s.id === highlight" :show-project="groupBy !== 'project'" @select="open(s.id)" />
          </div>
          <div v-if="!visible.length" class="px-4 py-10 text-center">
            <p class="text-sm text-highlighted font-medium">{{ tr('No sessions match') }}</p>
            <p class="text-sm text-muted">{{ tr('Try another search, or') }} <button type="button" class="underline cursor-pointer" @click="resetFilters(); showIdle = true">{{ tr('show everything') }}</button>.</p>
          </div>
          <p v-if="hiddenCount" class="px-3 py-2.5 text-xs text-dimmed">{{ hiddenText }} <button type="button" class="underline text-muted hover:text-highlighted cursor-pointer" @click="idleShown = true">{{ tr('Show') }}</button></p>
        </section>

        <section v-if="docked" class="flex-1 min-w-0 min-h-0 flex flex-col" :aria-label="tr('Selected session')">
          <SessionInspector v-if="selectedId" :key="selectedId" :session-id="selectedId" docked />
          <p v-else class="m-auto text-sm text-muted">{{ tr('Select a session to see its subagents and conversation.') }}</p>
        </section>
      </template>

      <!-- Live activity -->
      <ActivityFeed v-if="feedOpen" :events="live.events" :title="tr('Activity')" collapsible flush class="lg:w-[320px] shrink-0 border-t lg:border-t-0 lg:border-l obs-border max-h-[70vh] lg:max-h-none" :class="view === 'list' ? 'lg:hidden xl:flex' : ''" @collapse="feedOpen = false" />
      <button v-else type="button" class="shrink-0 lg:w-10 flex lg:flex-col items-center gap-2.5 px-3 py-2.5 lg:px-0 lg:py-3 border-t lg:border-t-0 lg:border-l obs-border bg-[var(--obs-surface)] text-muted hover:text-highlighted cursor-pointer" :aria-label="tr('Expand activity')" :title="tr('Expand activity')" @click="feedOpen = true">
        <UIcon name="i-lucide-panel-right-open" class="size-4" />
        <span class="text-xs lg:[writing-mode:vertical-rl]">{{ tr('Activity') }}</span>
      </button>
    </div>
  </div>
</template>
