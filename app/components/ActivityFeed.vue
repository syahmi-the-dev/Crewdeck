<script setup lang="ts">
import type { ActivityEvent } from '#shared/types'

const props = withDefaults(defineProps<{ events: ActivityEvent[], title?: string, compact?: boolean, showProject?: boolean, collapsible?: boolean, flush?: boolean }>(), { showProject: true })
defineEmits<{ collapse: [] }>()
const now = useNow()
const { open } = useInspector()
const live = useLive()

const filter = ref<'all' | 'you' | 'errors' | 'subagents'>('all')
const hovering = ref(false)
const frozen = ref<ActivityEvent[] | null>(null)
watch(hovering, (h) => { frozen.value = h ? [...props.events] : null })

const list = computed(() => {
  const src = frozen.value ?? props.events
  if (filter.value === 'you') return src.filter(e => ['approval.requested', 'turn.finished', 'notice.input'].includes(e.kind))
  if (filter.value === 'errors') return src.filter(e => e.tone === 'bad')
  if (filter.value === 'subagents') return src.filter(e => e.agentId)
  return src.filter(e => e.kind !== 'tool.started')
})
const pending = computed(() => (frozen.value ? props.events.length - frozen.value.length : 0))

function agentLabel(e: ActivityEvent) {
  if (!e.agentId) return null
  const s = live.value.sessions[e.sessionId]
  return titleCase(s?.agents.find(a => a.id === e.agentId)?.type ?? tr('subagent'))
}
const filterItems = computed(() => [
  { value: 'all', label: tr('All events') }, { value: 'you', label: tr('Needs you') }, { value: 'errors', label: tr('Errors') },
  // Only where subagent tool calls are sent (the Live overview).
  ...(props.events.some(e => e.kind === 'tool.started') ? [{ value: 'subagents', label: tr('Subagent actions') }] : [])
])
const icon = (e: ActivityEvent) => ({
  'session.started': 'i-lucide-power',
  'session.ended': 'i-lucide-circle-stop',
  'prompt.submitted': 'i-lucide-message-square-text',
  'approval.requested': 'i-lucide-hand',
  'agent.spawned': 'i-lucide-git-branch-plus',
  'agent.finished': 'i-lucide-git-merge',
  'task.completed': 'i-lucide-list-checks',
  'turn.finished': 'i-lucide-check-check',
  'turn.failed': 'i-lucide-circle-x',
  'tool.failed': 'i-lucide-triangle-alert',
  'tool.started': 'i-lucide-wrench',
  compact: 'i-lucide-fold-vertical',
  'notice.input': 'i-lucide-message-circle-question'
} as Record<string, string>)[e.kind] ?? 'i-lucide-dot'
</script>

<template>
  <!-- `flush`: a pane of its own (Live overview) instead of a card. -->
  <section class="flex flex-col min-h-0" :class="flush ? '' : 'obs-card'" :aria-label="title ?? tr('Activity')">
    <div class="flex items-center gap-2 pl-3 pr-2 h-10 border-b obs-border shrink-0">
      <h2 class="text-[13px] font-semibold text-highlighted">{{ title ?? tr('Activity') }}</h2>
      <USelect v-model="filter" :items="filterItems" size="xs" class="ml-auto w-36" :aria-label="tr('Show events')" />
      <UButton v-if="collapsible" icon="i-lucide-panel-right-close" size="xs" color="neutral" variant="ghost" :aria-label="tr('Collapse live activity')" :title="tr('Collapse')" @click="$emit('collapse')" />
    </div>
    <div v-if="pending > 0" class="px-3 py-1.5 text-[11px] text-center text-muted bg-elevated border-b obs-border">{{ tr('{n} new · paused while you read', { n: pending }) }}</div>
    <ol class="flex-1 overflow-y-auto" :class="compact ? 'max-h-[420px]' : ''" @mouseenter="hovering = true" @mouseleave="hovering = false">
      <li v-for="e in list" :key="e.id" class="obs-enter border-b border-[var(--ui-border-muted)] last:border-0">
        <button type="button" class="w-full text-left flex gap-2.5 px-3 py-2 hover:bg-elevated/60 cursor-pointer" @click="open(e.sessionId)">
          <UIcon :name="icon(e)" class="mt-0.5 size-3.5 shrink-0" :class="e.tone === 'bad' ? 'text-red-600 dark:text-red-400' : e.tone === 'warn' ? 'text-amber-600 dark:text-amber-400' : e.tone === 'good' ? 'text-green-700 dark:text-green-400' : 'text-dimmed'" />
          <span class="min-w-0 flex-1">
            <span class="block text-[13px] leading-snug line-clamp-2" :class="e.tone === 'bad' ? 'text-red-700 dark:text-red-300' : 'text-default'">{{ trServer(e.summary) }}</span>
            <span class="mt-0.5 flex items-baseline gap-1.5 text-[11px] text-dimmed min-w-0">
              <span v-if="showProject" class="truncate">{{ titleCase(e.projectName) }}</span>
              <span v-if="showProject" aria-hidden="true">·</span>
              <span class="truncate">{{ agentLabel(e) ?? `#${shortId(e.sessionId)}` }}</span>
              <span class="ml-auto tnum shrink-0" :title="formatDateTime(e.ts)">{{ formatAgo(e.ts, now) }}</span>
            </span>
          </span>
        </button>
      </li>
      <li v-if="!list.length" class="px-4 py-10 text-center text-sm text-muted">{{ tr('Nothing here yet.') }}</li>
    </ol>
  </section>
</template>
