<script setup lang="ts">
const live = useLive()
const now = useNow()
const route = useRoute()
const router = useRouter()
const { current: inspected, close: closeInspector } = useInspector()
const docked = useInspectorDocked()
const settingsOpen = useSettingsOpen()
const crewOpen = ref(false)

// Opening a session makes it the active one (marked on its Crew card); an open code panel's tree moves to its folder.
const active = useActiveSession()
const codePanel = useCodePanel()
const gallery = useGalleryPanel()

// Shortcuts (Settings → Shortcuts): one listener, in the capture phase so it is ahead of the editor and the browser.
const hotkeys = useHotkeys()
onHotkey('codePanel', () => { toggleCodePanel(active.value ? live.value.sessions[active.value]?.projectPath ?? null : null) })
onHotkey('gallery', () => { gallery.toggle() })
function onHotkeyDown(e: KeyboardEvent) {
  if (!dispatchHotkey(e, hotkeys.value)) return
  e.preventDefault()
  e.stopPropagation()
}
onMounted(() => window.addEventListener('keydown', onHotkeyDown, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onHotkeyDown, true))
// A file dropped beside a drop zone would open in place of the dashboard and lose what you typed. The editor and file inputs take their own.
function onStrayDrop(e: DragEvent) {
  if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files') || (e.target as Element).closest?.('.cm-editor, input[type=file]')) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'none'
}
onMounted(() => { window.addEventListener('dragover', onStrayDrop); window.addEventListener('drop', onStrayDrop) })
onBeforeUnmount(() => { window.removeEventListener('dragover', onStrayDrop); window.removeEventListener('drop', onStrayDrop) })
watch(inspected, (id) => { if (id) active.value = id }, { immediate: true })
watch(active, (id) => {
  if (id) localStorage.setItem('observer:active-session', id)
  const path = id ? live.value.sessions[id]?.projectPath : null
  if (path && codePanel.state.value.open) codePanel.state.value.root = path
})

const nav = computed(() => [
  { to: '/', label: tr('Live') },
  { to: '/projects', label: tr('Projects') },
  { to: '/history', label: tr('History') },
  { to: '/analytics', label: tr('Analytics') },
  { to: '/approvals', label: tr('Approvals'), badge: live.value.openApprovals || null }
])
const isActive = (to: string) => (to === '/' ? route.path === '/' : route.path.startsWith(to) || (to === '/projects' && route.path.startsWith('/project')))

// One search box for the whole app. Live and History filter as you type (their filters live in
// the URL); from any other page, Enter searches the live sessions.
const SEARCHABLE = ['/', '/history']
const draft = ref('')
const search = computed({
  get: () => (SEARCHABLE.includes(route.path) ? (typeof route.query.q === 'string' ? route.query.q : '') : draft.value),
  set: (v: string) => {
    if (SEARCHABLE.includes(route.path)) router.replace({ query: { ...route.query, q: v || undefined } })
    else draft.value = v
  }
})
function submitSearch() {
  if (SEARCHABLE.includes(route.path) || !draft.value.trim()) return
  const q = draft.value
  draft.value = ''
  navigateTo({ path: '/', query: { q } })
}
const searchInput = useTemplateRef<{ inputRef: HTMLInputElement }>('searchInput')
defineShortcuts({ meta_k: () => searchInput.value?.inputRef?.focus(), ctrl_k: () => searchInput.value?.inputRef?.focus() })
const isMac = computed(() => import.meta.client && /Mac/i.test(navigator.platform))

const lastEventLabel = computed(() => (live.value.lastEventAt ? formatAgo(live.value.lastEventAt, now.value) : tr('no events yet')))

const inspectorOpen = computed({
  get: () => !!inspected.value && !docked.value,
  set: (v) => { if (!v) closeInspector() }
})

const inCodePanel = (e: Event) => {
  const t = ((e as CustomEvent).detail?.originalEvent?.target ?? e.target) as Element | null
  return !!t?.closest?.('[data-code-panel]')
}
const inspectorContent = {
  onInteractOutside: (e: Event) => { if (inCodePanel(e)) e.preventDefault() },
  onEscapeKeyDown: (e: KeyboardEvent) => { if ((e.target as Element | null)?.closest?.('[data-code-panel]')) e.preventDefault() }
}

// Slide-over width: dragged by its left edge (or arrow keys on it), kept in this browser.
// From INSPECTOR_MIN up to the whole window. The panel is teleported, so the width travels as a root CSS variable.
const INSPECTOR_MIN = 420
const inspectorWidth = ref(920)
function setInspectorWidth(px: number) {
  inspectorWidth.value = Math.round(Math.min(window.innerWidth, Math.max(INSPECTOR_MIN, px)))
  document.documentElement.style.setProperty('--obs-inspector-w', `${inspectorWidth.value}px`)
  localStorage.setItem('obs-inspector-width', String(inspectorWidth.value))
}
onMounted(() => setInspectorWidth(Number(localStorage.getItem('obs-inspector-width')) || 920))
function dragInspector(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  const move = (m: PointerEvent) => setInspectorWidth(window.innerWidth - m.clientX)
  el.setPointerCapture(e.pointerId)
  el.addEventListener('pointermove', move)
  el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), { once: true })
}
</script>

<template>
  <div class="min-h-screen flex flex-col">
    <header class="sticky top-0 z-30 h-12 shrink-0 flex items-center gap-3 sm:gap-5 px-4 border-b obs-border bg-[var(--obs-surface)]">
      <NuxtLink to="/" class="flex items-center gap-2 shrink-0" :aria-label="tr('Crewdeck home')">
        <svg viewBox="0 0 32 32" class="size-5" aria-hidden="true"><rect x="7" y="9.5" width="18" height="11.5" rx="4.5" fill="none" class="stroke-[var(--obs-accent-mid)]" stroke-width="2.2"/><path d="M16 9.5V6.2" fill="none" class="stroke-[var(--obs-accent-mid)]" stroke-width="2.2" stroke-linecap="round"/><circle cx="16" cy="5" r="1.7" class="fill-[var(--obs-accent-mid)]"/><circle cx="12.4" cy="15.2" r="1.8" class="fill-[var(--obs-accent-mid)]"/><circle cx="19.6" cy="15.2" r="1.8" class="fill-[var(--obs-accent-mid)]"/><path d="M4.5 23.8h23l-2.6 4.2H7.1z" class="fill-[var(--obs-accent-mid)]"/></svg>
        <span class="hidden sm:block text-[13px] font-semibold tracking-tight text-highlighted">Crewdeck</span>
      </NuxtLink>

      <nav class="flex items-center gap-0.5 min-w-0 overflow-x-auto" :aria-label="tr('Main')">
        <NuxtLink
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          class="h-7 px-2.5 rounded-md text-[13px] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          :class="isActive(item.to) ? 'bg-elevated text-highlighted font-semibold' : 'text-muted hover:text-highlighted'"
          :aria-current="isActive(item.to) ? 'page' : undefined"
        >
          {{ item.label }}
          <span v-if="item.badge" class="min-w-4 h-4 px-1 rounded-sm text-[11px] font-semibold leading-4 text-center st-needs_approval st-pill tnum">{{ item.badge }}</span>
        </NuxtLink>
      </nav>

      <div class="ml-auto flex items-center gap-3 shrink-0">
        <UInput
          ref="searchInput"
          v-model="search"
          icon="i-lucide-search"
          size="sm"
          :placeholder="route.path === '/history' ? tr('Search sessions and conversations') : tr('Search sessions')"
          class="hidden md:block w-64"
          :aria-label="tr('Search sessions')"
          @keydown.enter="submitSearch"
        >
          <template #trailing>
            <UKbd v-if="!search" :value="isMac ? 'meta' : 'ctrl'" size="sm" /><UKbd v-if="!search" value="K" size="sm" />
          </template>
        </UInput>
        <span class="flex items-center gap-1.5 text-xs text-muted" :title="live.connected ? tr('Live stream connected · last event {ago}', { ago: lastEventLabel }) : tr('Reconnecting to Crewdeck')">
          <span class="obs-dot" :class="live.connected ? 'bg-[var(--obs-accent-mid)] obs-pulse' : 'bg-orange-500'" aria-hidden="true" />
          <span class="hidden sm:inline">{{ live.connected ? tr('Live') : tr('Reconnecting…') }}</span>
        </span>
        <NewChatButton />
        <UsageLimits />
        <PauseAllButton />
        <UpdateButton />
        <UButton icon="i-lucide-bot" size="sm" color="neutral" variant="outline" :aria-label="tr('Crew theme')" :title="tr('Crew theme: who acts for your agents')" @click="crewOpen = true" />
        <UButton icon="i-lucide-settings-2" size="sm" color="neutral" variant="outline" :aria-label="tr('Settings')" :title="tr('Settings')" @click="settingsOpen = true" />
      </div>
    </header>

    <main class="flex-1 min-w-0">
      <slot />
    </main>

    <!-- Not modal, so the code panel (left) stays usable beside it; clicks, focus and Esc there don't close it. -->
    <USlideover
      v-model:open="inspectorOpen"
      side="right"
      :modal="false"
      :content="inspectorContent"
      :title="tr('Agent inspector')"
      :description="tr('Details of the selected Claude Code session')"
      :ui="{ content: 'z-40 w-full sm:max-w-[min(var(--obs-inspector-w,920px),100vw)] bg-[var(--ui-bg)]' }"
    >
      <template #content>
        <div
          role="separator"
          aria-orientation="vertical"
          :aria-label="tr('Resize the session panel')"
          :aria-valuenow="inspectorWidth"
          :aria-valuemin="INSPECTOR_MIN"
          tabindex="0"
          :title="tr('Drag to resize')"
          class="hidden sm:block absolute inset-y-0 left-0 z-10 w-2 cursor-col-resize touch-none select-none outline-none hover:bg-[var(--obs-accent)]/40 focus-visible:bg-[var(--obs-accent)]/60"
          @pointerdown="dragInspector"
          @mousedown.prevent
          @keydown.left.prevent="setInspectorWidth(inspectorWidth + 40)"
          @keydown.right.prevent="setInspectorWidth(inspectorWidth - 40)"
        />
        <SessionInspector v-if="inspected" :key="inspected" :session-id="inspected" @close="closeInspector" />
      </template>
    </USlideover>

    <UModal
      v-model:open="settingsOpen"
      :title="tr('Settings')"
      :description="tr('Preferences for Crewdeck')"
      :ui="{ content: 'w-full sm:max-w-[860px] bg-[var(--obs-surface)]' }"
    >
      <template #content>
        <SettingsPanel closable @close="settingsOpen = false" />
      </template>
    </UModal>
    <UModal v-model:open="crewOpen" :title="tr('Crew theme')" :description="tr('The characters that act for your agents')" :ui="{ content: 'w-full sm:max-w-[min(1200px,94vw)] bg-[var(--obs-surface)]', body: 'text-[13px] sm:min-h-[400px]' }">
      <template #body><CrewThemeSettings /></template>
    </UModal>
    <FolderAccessDialog />
    <WhatsNew />
    <CodePanel />
    <GalleryPanel />
  </div>
</template>
