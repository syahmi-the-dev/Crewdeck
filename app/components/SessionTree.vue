<script setup lang="ts">
import type { AgentView, SessionView } from '#shared/types'
import { totalTokens } from '#shared/types'

// Graph view: every session with its subagent tree, all on one screen. Running subagents come first;
// finished ones stay visible but dimmed, and long tails fold behind a toggle.
const props = defineProps<{ sessions: SessionView[] }>()
const now = useNow()
const { open } = useInspector()
const FINISHED_SHOWN = 3
const { masonry, setCardRef, cardStyle } = useMasonryGrid(16)
const expanded = ref<Set<string>>(new Set())
function toggle(id: string) {
  const n = new Set(expanded.value)
  n.has(id) ? n.delete(id) : n.add(id)
  expanded.value = n
}
const isLive = (a: AgentView) => a.status === 'working' || a.status === 'needs_approval'

const cards = computed(() => props.sessions.map((s) => {
  const subs = s.agents.filter(a => !a.isMain)
  const live = subs.filter(isLive)
  const done = subs.filter(a => !isLive(a)).reverse()
  const all = expanded.value.has(s.id)
  return {
    s,
    meta: sessionMeta(s),
    agents: [...live, ...(all ? done : done.slice(0, FINISHED_SHOWN))],
    hidden: all ? 0 : Math.max(0, done.length - FINISHED_SHOWN),
    foldable: done.length > FINISHED_SHOWN,
    total: subs.length,
    working: live.length,
    modelEffort: sessionModelEffort(s)
  }
}))
</script>

<template>
  <div class="space-y-4">
    <div
      class="grid gap-x-4 items-start grid-cols-[repeat(auto-fit,minmax(min(480px,100%),1fr))]"
      :class="masonry ? 'auto-rows-[8px] gap-y-0 -mb-4' : 'gap-y-4'"
    >
      <article
        v-for="c in cards"
        :key="c.s.id"
        :ref="el => setCardRef(c.s.id, el)"
        :data-session-id="c.s.id"
        :style="cardStyle(c.s.id)"
        class="obs-card obs-enter min-w-0 relative group"
      >
        <PinButton :id="c.s.id" corner />
        <button
          type="button"
          class="w-full text-left p-3 flex flex-col gap-1.5 cursor-pointer hover:bg-elevated/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--obs-accent)]"
          :aria-label="`${titleCase(c.s.projectName)} session, ${c.meta.label}. Open details.`"
          @click="open(c.s.id)"
        >
          <span class="flex items-center gap-2 min-w-0">
            <span class="obs-dot" :class="[c.meta.dot, c.meta.pulse ? 'obs-pulse' : '']" aria-hidden="true" />
            <span class="min-w-0 truncate text-sm font-semibold text-highlighted">{{ c.s.title || c.s.currentTask || 'No task yet' }}</span>
            <span class="shrink-0 font-mono text-[11px] text-dimmed">#{{ shortId(c.s.id) }}</span>
            <span class="ml-auto shrink-0 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium" :class="c.meta.pill">
              <UIcon :name="c.meta.icon" class="size-3.5" />{{ c.meta.label }}
            </span>
          </span>
          <span class="pl-4 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span class="rounded-md border px-1.5 py-0.5 font-medium" v-bind="projectBadge(c.s.projectColor)" :title="c.s.projectPath">{{ titleCase(c.s.projectName) }}</span>
            <span v-if="c.s.source && c.s.source !== 'unknown'" class="rounded-md border obs-border px-1.5 py-0.5 text-muted">{{ c.s.source }}</span>
            <span v-if="c.modelEffort" class="rounded-md border obs-border bg-elevated px-1.5 py-0.5 text-toned">{{ c.modelEffort }}</span>
            <RemoteBadge :session="c.s" />
            <span class="text-xs text-muted tnum truncate">
              {{ [formatDuration((c.s.endedAt ?? now) - c.s.startedAt), `${formatTokens(totalTokens(c.s.tokens))} tokens`, c.total ? `${c.working} of ${plural(c.total, 'subagent')} working` : null].filter(Boolean).join(' · ') }}
            </span>
          </span>
          <span class="pl-4 text-xs truncate" :class="c.s.status === 'failed' ? 'text-red-700 dark:text-red-400' : 'text-dimmed'">{{ sessionPhase(c.s, now) }}</span>
        </button>
        <div v-if="c.s.status === 'needs_approval' && c.s.openApproval?.until" class="pl-7 pr-3 pb-3">
          <ApprovalButtons :approval="c.s.openApproval" :session-id="c.s.id" />
        </div>

        <ul v-if="c.total" class="ml-[15px] mr-3 mb-3 py-0.5 border-l border-[var(--ui-border-accented)] space-y-1.5">
          <li v-for="a in c.agents" :key="a.id" class="flex items-center">
            <span class="w-3.5 h-px shrink-0" :class="isLive(a) ? 'bg-teal-500' : 'bg-[var(--ui-border-accented)]'" aria-hidden="true" />
            <button
              type="button"
              class="flex-1 min-w-0 flex items-start gap-2.5 px-2.5 py-2 rounded-md border bg-[var(--ui-bg)] text-left cursor-pointer hover:bg-elevated/60 focus-visible:outline-2 focus-visible:outline-[var(--obs-accent)]"
              :class="isLive(a) ? 'border-teal-600/40' : 'obs-border'"
              @click="open(c.s.id, 'overview', a.id)"
            >
              <span class="mt-1.5 size-2 rounded-[2px] shrink-0" :class="[agentMeta(a).dot, a.status === 'working' ? 'obs-pulse' : '']" aria-hidden="true" />
              <span class="flex-1 min-w-0 flex flex-col gap-0.5">
                <span class="flex items-baseline gap-2 text-[13px] min-w-0">
                  <span class="shrink-0 font-medium" :class="isLive(a) ? 'text-highlighted' : 'text-muted'">{{ titleCase(a.type) }}</span>
                  <span class="truncate text-muted">{{ a.description || 'No task description' }}</span>
                </span>
                <span class="flex items-baseline gap-2 text-[11px] text-dimmed min-w-0">
                  <span class="flex-1 min-w-0 truncate" :class="a.currentTool && isLive(a) ? 'font-mono' : ''" :title="a.currentTool ?? undefined">{{ agentAction(a) }}</span>
                </span>
              </span>
              <span class="shrink-0 flex flex-col items-end gap-1 text-[11px]">
                <span class="rounded-md px-1.5 py-0.5 font-medium" :class="agentMeta(a).pill">{{ agentMeta(a).label }}</span>
                <span class="rounded-md border obs-border bg-elevated px-1.5 leading-4 text-toned whitespace-nowrap" :class="a.model || a.effort ? '' : 'invisible'">{{ modelEffortLabel(a.model, a.effort) ?? '–' }}</span>
              </span>
            </button>
          </li>
          <li v-if="c.foldable" class="flex items-center">
            <span class="w-3.5 h-px shrink-0 bg-[var(--ui-border-accented)]" aria-hidden="true" />
            <button type="button" class="flex-1 min-h-[30px] px-2.5 rounded-md border border-dashed border-[var(--ui-border-accented)] text-left text-xs text-muted hover:text-highlighted inline-flex items-center gap-1.5 cursor-pointer" :aria-expanded="expanded.has(c.s.id)" @click="toggle(c.s.id)">
              <UIcon :name="expanded.has(c.s.id) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="size-3.5" />
              {{ expanded.has(c.s.id) ? 'Show fewer finished subagents' : `${c.hidden} more finished subagents` }}
            </button>
          </li>
        </ul>
        <p v-else class="pl-7 pr-3 pb-3 text-xs text-dimmed">No subagents.</p>
      </article>
    </div>
  </div>
</template>
