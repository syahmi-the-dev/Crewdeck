<script setup lang="ts">
// Session tabs: the sessions opened in the panel lately, as tabs above it (docked pane and slide-over alike), so you
// can hop between a few chats. Kept in this browser (localStorage `observer:session-tabs`, up to 8; the oldest one
// that is not open drops off). A tab's dot is the session's status colour; × removes the tab, not the session.
const props = defineProps<{ current: string }>()
const live = useLive()
const { open } = useInspector()
const KEY = 'observer:session-tabs'
const MAX = 8
const tabs = useState<{ id: string, label: string }[]>('session-tabs', () => {
  if (!import.meta.client) return []
  try { return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as { id: string, label: string }[]).filter(t => typeof t?.id === 'string').slice(0, MAX) } catch { return [] }
})
const save = () => localStorage.setItem(KEY, JSON.stringify(tabs.value))

function labelOf(id: string, fallback = 'Session'): string {
  const s = live.value.sessions[id]
  const text = s ? (s.title || s.lastPrompt || titleCase(s.projectName)) : fallback
  return text.replace(/\s+/g, ' ').trim().slice(0, 60) || fallback
}
// The open session joins the tabs (at the end); a full strip drops its oldest other tab.
watch(() => props.current, (id) => {
  if (!id) return
  const at = tabs.value.findIndex(t => t.id === id)
  if (at < 0) {
    tabs.value.push({ id, label: labelOf(id) })
    while (tabs.value.length > MAX) tabs.value.splice(tabs.value.findIndex(t => t.id !== id), 1)
    save()
  }
}, { immediate: true })
// 'Session' is the stored placeholder of a tab whose session is not known yet: shown in the chosen language.
const shown = (label: string) => (label === 'Session' ? tr('Session') : label)
// Keep labels fresh (titles arrive later than the first prompt).
watch(() => tabs.value.map(t => labelOf(t.id, t.label)), (labels) => {
  let changed = false
  tabs.value.forEach((t, i) => { if (labels[i] && labels[i] !== t.label) { t.label = labels[i]!; changed = true } })
  if (changed) save()
})
function close(id: string) {
  const i = tabs.value.findIndex(t => t.id === id)
  if (i < 0) return
  tabs.value.splice(i, 1)
  save()
  if (id === props.current) { const next = tabs.value[Math.min(i, tabs.value.length - 1)]; if (next) open(next.id) }
}
const dot = (id: string) => {
  const s = live.value.sessions[id]
  return s ? sessionMeta(s).dot : SESSION_STATUS.ended.dot
}
</script>

<template>
  <div v-if="tabs.length > 1" class="flex items-stretch gap-px overflow-x-auto border-b obs-border bg-[var(--obs-surface)]" role="tablist" :aria-label="tr('Open sessions')">
    <div
      v-for="t in tabs" :key="t.id"
      class="group flex items-center gap-1.5 max-w-52 min-w-24 shrink-0 pl-2.5 pr-1 py-1.5 text-xs cursor-pointer border-b-2"
      :class="t.id === current ? 'border-[var(--ui-primary)] text-highlighted bg-elevated' : 'border-transparent text-muted hover:text-highlighted hover:bg-elevated/60'"
      role="tab" :aria-selected="t.id === current" tabindex="0" :title="shown(t.label)"
      @click="t.id !== current && open(t.id)" @keydown.enter="open(t.id)" @auxclick.middle.prevent="close(t.id)"
    >
      <span class="obs-dot shrink-0" :class="dot(t.id)" aria-hidden="true" />
      <span class="truncate flex-1">{{ shown(t.label) }}</span>
      <button type="button" class="shrink-0 rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--ui-bg-accented)] cursor-pointer" :class="t.id === current ? 'opacity-60' : ''" :aria-label="tr('Close tab {name}', { name: shown(t.label) })" @click.stop="close(t.id)">
        <UIcon name="i-lucide-x" class="size-3" />
      </button>
    </div>
  </div>
</template>
