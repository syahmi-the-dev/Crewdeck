<script setup lang="ts">
import type { SessionView } from '#shared/types'
import { totalTokens } from '#shared/types'

const props = defineProps<{ session: SessionView, showProject?: boolean }>()
const now = useNow()
const { open } = useInspector()

const s = computed(() => props.session)
const meta = computed(() => sessionMeta(s.value))
const subagents = computed(() => s.value.agents.filter(a => !a.isMain))
const activeSubagents = computed(() => subagents.value.filter(a => a.status === 'working' || a.status === 'needs_approval'))
const subagentsWorking = computed(() => activeSubagents.value.length)
const elapsed = computed(() => formatDuration((s.value.endedAt ?? now.value) - s.value.startedAt))
const modelEffort = computed(() => sessionModelEffort(s.value))
const phase = computed(() => sessionPhase(s.value, now.value))
const progressPct = computed(() => (s.value.taskProgress ? Math.round((s.value.taskProgress.done / s.value.taskProgress.total) * 100) : 0))
const tokensTitle = computed(() => {
  const t = s.value.tokens
  return [
    tr('Input {n}', { n: formatNumber(t.input) }),
    tr('Output {n}', { n: formatNumber(t.output) }),
    tr('Cache read {n}', { n: formatNumber(t.cacheRead) }),
    tr('Cache write {n}', { n: formatNumber(t.cacheWrite) }),
    ...(t.asOf ? [tr('as of {time}', { time: formatClock(t.asOf, true) })] : [])
  ].join(' · ')
})
</script>

<template>
  <article
    class="obs-card obs-transition obs-enter p-4 flex flex-col gap-3 cursor-pointer hover:border-[var(--ui-border-accented)] focus-visible:outline-2 focus-visible:outline-[var(--obs-accent)]"
    :class="meta.edge"
    tabindex="0"
    role="button"
    :aria-label="`${tr('{name} session, {status}.', { name: titleCase(s.projectName), status: meta.label })} ${tr('Open details.')}`"
    @click="open(s.id)"
    @keydown.enter.prevent="open(s.id)"
  >
    <!-- Line 1: who and status. Line 2: model, where it runs, permission mode. -->
    <header class="space-y-1.5 pb-3 border-b obs-border">
      <div class="flex items-center gap-1.5 min-w-0">
        <template v-if="showProject !== false">
          <UIcon name="i-lucide-folder" class="size-3.5 text-dimmed shrink-0" />
          <span class="truncate text-[13px] font-semibold text-highlighted">{{ titleCase(s.projectName) }}</span>
        </template>
        <UIcon v-else :name="agentIcon('Session')" class="size-3.5 text-muted shrink-0" />
        <span class="font-mono text-[11px] text-muted shrink-0">#{{ shortId(s.id) }}</span>
        <StatusPill :status="s.status" :session="s" class="ml-auto shrink-0" />
      </div>
      <div class="flex items-center gap-1.5 text-[11px] text-muted min-w-0 min-h-[20px]">
        <span v-if="modelEffort" class="truncate rounded-md border obs-border bg-elevated px-1.5 py-0.5 text-toned">{{ modelEffort }}</span>
        <span v-if="s.source && s.source !== 'unknown'" class="inline-flex items-center gap-1 shrink-0 rounded-md border obs-border px-1.5 py-0.5 text-muted"><UIcon :name="sourceIcon(s.source)" class="size-3" />{{ sourceLabel(s.source) }}</span>
        <span v-if="subagentsWorking" class="inline-flex items-center gap-1 shrink-0 text-xs text-highlighted font-medium" :title="tr('{working} of {total} subagents working', { working: subagentsWorking, total: subagents.length })">
          <UIcon name="i-lucide-bot" class="size-3.5" />{{ tr('{n} working', { n: subagentsWorking }) }}
          <span class="size-2 rounded-full st-running_tool st-dot obs-pulse" aria-hidden="true" />
        </span>
        <span
          v-if="s.permissionMode && s.permissionMode !== 'default'"
          class="ml-auto shrink-0 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded"
          :class="s.permissionMode === 'bypassPermissions' ? 'bg-red-500 text-white' : 'bg-elevated text-muted'"
          :title="tr('Permission mode: {mode}', { mode: s.permissionMode })"
        >{{ s.permissionMode === 'bypassPermissions' ? tr('bypass') : s.permissionMode }}</span>
      </div>
    </header>

    <div class="min-h-[2.5em]">
      <p v-if="s.title" class="text-sm font-semibold text-highlighted leading-snug truncate">{{ s.title }}</p>
      <p class="text-sm leading-snug" :class="s.title ? 'text-muted line-clamp-1' : 'text-highlighted line-clamp-2'">
        {{ s.currentTask || tr('No task yet') }}
      </p>
    </div>

    <div class="space-y-1.5">
      <div v-if="s.taskProgress" class="flex items-center gap-2">
        <div class="flex-1 h-1.5 rounded-full bg-elevated overflow-hidden" role="progressbar" :aria-valuenow="s.taskProgress.done" :aria-valuemax="s.taskProgress.total" :aria-label="tr('Tasks completed')">
          <div class="h-full rounded-full bg-[var(--obs-accent)] transition-[width] duration-500" :style="{ width: `${progressPct}%` }" />
        </div>
        <span class="text-[11px] text-muted tnum whitespace-nowrap">{{ tr('{done} of {total} tasks', { done: s.taskProgress.done, total: s.taskProgress.total }) }}</span>
      </div>
      <div class="text-xs truncate" :class="s.status === 'failed' ? meta.text : s.status === 'needs_approval' ? [meta.text, 'font-medium'] : 'text-muted'" :title="phase">
        {{ phase }}
      </div>
      <ApprovalButtons v-if="s.status === 'needs_approval' && s.openApproval" :approval="s.openApproval" :session-id="s.id" />
    </div>

    <ul v-if="subagents.length" class="rounded-lg obs-surface-2 border obs-border divide-y divide-[var(--obs-border)]">
      <!-- Finished subagents are dimmed; running ones stay highlighted. -->
      <li v-for="a in subagents.slice(-4)" :key="a.id" class="flex items-start gap-2 px-2.5 py-2 min-w-0" :class="activeSubagents.includes(a) ? '' : 'opacity-70'">
        <UIcon :name="agentIcon(a.type)" class="mt-0.5 size-3.5 text-muted shrink-0" />
        <div class="flex-1 min-w-0 flex flex-col gap-0.5">
          <div class="flex items-baseline gap-2 text-xs min-w-0">
            <span class="font-medium text-highlighted shrink-0">{{ titleCase(a.type) }}</span>
            <span class="truncate text-muted" :title="a.description ?? ''">{{ a.description || tr('No task description') }}</span>
          </div>
          <span class="text-[11px] text-dimmed truncate" :class="a.currentTool && activeSubagents.includes(a) ? 'font-mono' : ''" :title="a.currentTool ?? undefined">{{ agentAction(a) }}</span>
        </div>
        <div class="shrink-0 flex flex-col items-end gap-1 text-[11px]">
          <span class="rounded-md px-1.5 py-0.5 font-medium" :class="agentMeta(a).pill">{{ agentMeta(a).label }}</span>
          <span class="rounded-md border obs-border bg-elevated px-1.5 leading-4 text-toned whitespace-nowrap" :class="a.model || a.effort ? '' : 'invisible'">{{ modelEffortLabel(a.model, a.effort) ?? '–' }}</span>
        </div>
      </li>
      <li v-if="subagents.length > 4" class="px-2.5 py-1 text-[11px] text-dimmed">{{ tr('+{n} earlier subagents', { n: subagents.length - 4 }) }}</li>
    </ul>

    <footer class="flex items-center gap-3.5 text-[11px] text-muted tnum pt-0.5">
      <span class="inline-flex items-center gap-1" :title="tr('Elapsed since the session started')"><UIcon name="i-lucide-clock-3" class="size-3.5" />{{ elapsed }}</span>
      <span class="inline-flex items-center gap-1" :title="tokensTitle"><UIcon name="i-lucide-coins" class="size-3.5" />{{ formatTokens(totalTokens(s.tokens)) }}</span>
      <span class="inline-flex items-center gap-1" :title="tr('Tool calls')"><UIcon name="i-lucide-wrench" class="size-3.5" />{{ s.toolCalls }}</span>
      <span class="ml-auto text-dimmed" :title="tr('Last event {time}', { time: formatClock(s.lastEventAt, true) })">{{ formatAgo(s.lastEventAt, now) }}</span>
    </footer>
  </article>
</template>
