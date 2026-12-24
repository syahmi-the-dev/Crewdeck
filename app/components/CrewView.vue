<script setup lang="ts">
import type { AgentStatus, AgentView, SessionStatus, SessionView } from '#shared/types'
import { totalTokens } from '#shared/types'

// Crew view: each session is a card with its main agent (Captain) in a profile circle and its subagents
// (Bolts) on a bench, each animated by its status (CrewBot.vue). Same order and click targets as the graph.
// `highlightId`: the keyboard triage highlight (useTriage), a dashed neutral frame apart from the lime "last opened" outline.
const props = defineProps<{ sessions: SessionView[], highlightId?: string | null }>()
const now = useNow()
const { open } = useInspector()
const active = useActiveSession()
const FINISHED_SHOWN = 3
const { masonry, setCardRef, cardStyle } = useMasonryGrid(80) // Matches gap-y-20 (5rem): 56px for -top-14 circle + 24px gap.

// Status owns colour, in two shades of one hue: the border (circle and card) and the robot's background. Light mode: a pale
// fill in a dark border; dark mode: a deep fill in a bright one. Both are opaque.
const SESSION_RING: Record<SessionStatus, string> = {
  thinking: 'border-lime-600 dark:border-lime-300', running_tool: 'border-teal-700 dark:border-teal-300', waiting_subagent: 'border-sky-600 dark:border-sky-400',
  needs_approval: 'border-amber-500 dark:border-amber-300', your_turn: 'border-fuchsia-600 dark:border-fuchsia-400', failed: 'border-red-600 dark:border-red-400',
  unresponsive: 'border-orange-600 dark:border-orange-400', idle: 'border-stone-400 dark:border-stone-500', ended: 'border-stone-300 dark:border-stone-600'
}
const SESSION_FILL: Record<SessionStatus, string> = {
  thinking: 'bg-lime-300 dark:bg-lime-500', running_tool: 'bg-teal-400 dark:bg-teal-600', waiting_subagent: 'bg-sky-300 dark:bg-sky-600',
  needs_approval: 'bg-amber-300 dark:bg-amber-500', your_turn: 'bg-fuchsia-300 dark:bg-fuchsia-600', failed: 'bg-red-300 dark:bg-red-600',
  unresponsive: 'bg-orange-300 dark:bg-orange-600', idle: 'bg-stone-200 dark:bg-stone-700', ended: 'bg-stone-100 dark:bg-stone-800'
}
const PAUSING_FILL = 'bg-violet-300 dark:bg-violet-600'
// A subagent's circle: the main agent's colours for the same state; finished ones stay quiet.
const DONE_LOOK: Partial<Record<AgentStatus, string>> = {
  completed: 'border-green-900 bg-green-700 dark:border-green-700 dark:bg-green-900',
  stopped: `${SESSION_RING.ended} ${SESSION_FILL.ended}`
}
function agentCircle(a: AgentView): string {
  const s = a.status === 'working' ? (a.currentTool ? 'running_tool' : 'thinking') : a.status === 'needs_approval' ? 'needs_approval' : 'failed'
  return DONE_LOOK[a.status] ?? `${SESSION_RING[s]} ${SESSION_FILL[s]}`
}

// A working subagent acts out its current tool; with none open it thinks.
function activity(tool: string | null): string {
  if (!tool) return 'thinking'
  const t = tool.toLowerCase()
  if (/todo|task|plan/.test(t)) return 'planning'
  if (/bash|powershell|command|terminal|shell|exec/.test(t)) return 'typing'
  if (/edit|write|replace|notebook|create|patch|delete|move/.test(t)) return 'hammering'
  if (/read|grep|glob|search|find|list|view|fetch|web|browse|get/.test(t)) return 'searching'
  return 'planning'
}
const boltState = (a: AgentView) => (a.status === 'working' ? activity(a.currentTool) : a.status)
// Head colour = agent type (same families as agentIcon).
function headColor(type: string): string {
  const t = type.toLowerCase()
  if (t.includes('explore')) return '#7dd3fc'
  if (t.includes('plan')) return '#c4b5fd'
  if (t.includes('general')) return '#fde047' // not lime: that is the Thinking circle
  return '#fdba74'
}
const isLive = (a: AgentView) => a.status === 'working' || a.status === 'needs_approval'

// Hide = the existing Dismiss: the session goes Idle, off the board unless "Show idle sessions" is on. Its next event brings it back.
const canHide = (s: SessionView) => !['idle', 'ended', 'needs_approval'].includes(s.status)
const hiding = ref<string | null>(null)
async function hide(id: string) {
  hiding.value = id
  try { await $fetch(`/api/sessions/${id}/dismiss`, { method: 'POST' }) } finally { hiding.value = null }
}

const cards = computed(() => props.sessions.map((s) => {
  const subs = s.agents.filter(a => !a.isMain)
  const live = subs.filter(isLive)
  const done = subs.filter(a => !isLive(a)).reverse()
  return {
    s,
    meta: sessionMeta(s),
    ring: isPausing(s) ? PAUSING_RING : SESSION_RING[s.status] ?? SESSION_RING.idle,
    fill: isPausing(s) ? PAUSING_FILL : SESSION_FILL[s.status] ?? SESSION_FILL.idle,
    agents: [...live, ...done.slice(0, FINISHED_SHOWN)],
    hidden: Math.max(0, done.length - FINISHED_SHOWN),
    total: subs.length,
    working: live.length,
    modelEffort: sessionModelEffort(s)
  }
}))
</script>

<template>
  <div
    class="grid gap-x-4 pt-14 items-start grid-cols-[repeat(auto-fill,minmax(min(360px,100%),1fr))]"
    :class="masonry ? 'auto-rows-[8px] gap-y-0 -mb-20' : 'gap-y-20'"
  >
    <article
      v-for="c in cards"
      :key="c.s.id"
      :ref="el => setCardRef(c.s.id, el)"
      :data-session-id="c.s.id"
      :style="cardStyle(c.s.id)"
      class="obs-enter relative min-w-0 pt-16 flex flex-col rounded-md border-2 bg-[var(--obs-surface)] transition-colors duration-500 scroll-mt-16 scroll-mb-4"
      :class="[c.ring, c.s.id === active ? 'outline-2 outline-offset-4 outline-[var(--obs-accent)] shadow-[0_0_0_6px_var(--obs-accent-soft)]' : '']"
      :aria-current="c.s.id === active ? 'true' : undefined"
    ><!-- Not .obs-card: its unlayered border colour would beat the status ring class. The outline matches the robot circle. -->
      <!-- Keyboard highlight: outside the lime outline and its glow, under the profile circle (drawn later). -->
      <span v-if="c.s.id === highlightId" class="pointer-events-none absolute -inset-2.5 rounded-lg border-2 border-dashed border-[var(--ui-text-highlighted)]" aria-hidden="true" />
      <!-- Top corners, beside the profile circle: model + effort (left), project and source (right). -->
      <div class="absolute top-2 inset-x-2 flex justify-between items-start gap-2 text-[11px]">
        <span v-if="c.modelEffort" class="max-w-[calc(50%-64px)] truncate rounded-md border obs-border bg-elevated px-1.5 py-0.5 text-toned" :title="c.modelEffort">{{ c.modelEffort }}</span>
        <span v-else />
        <span class="max-w-[calc(50%-64px)] flex flex-col items-end gap-1">
          <span class="max-w-full truncate rounded-md border px-1.5 py-0.5 font-medium" v-bind="projectBadge(c.s.projectColor)" :title="c.s.projectPath">{{ titleCase(c.s.projectName) }}</span>
          <span class="max-w-full flex items-center gap-1">
            <RemoteBadge :session="c.s" />
            <span class="min-w-0 truncate rounded-md border obs-border px-1.5 py-0.5 text-muted">{{ c.s.source }}</span>
          </span>
        </span>
      </div>
      <button
        type="button"
        class="absolute -top-14 left-1/2 -ml-14 size-28 rounded-full border-4 bg-[var(--obs-surface)] overflow-hidden cursor-pointer transition-colors duration-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--obs-accent)]"
        :class="c.ring"
        :aria-label="`${c.s.projectName} session, ${c.meta.label}.${c.s.id === highlightId ? ' Keyboard highlight.' : ''} Open details.`"
        @click="open(c.s.id)"
      >
        <span class="block size-full" :class="c.fill"><CrewBot kind="captain" :state="c.s.status" /></span>
      </button>

      <!-- Inset focus ring: the browser's default ring sits outside the button and paints over the card outline. -->
      <button type="button" class="px-4 pb-3 flex flex-col items-center gap-1 text-center cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--obs-accent)]" @click="open(c.s.id)">
        <span class="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium" :class="c.meta.pill">
          <UIcon :name="c.meta.icon" class="size-3.5" />{{ c.meta.label }}<template v-if="waitingFor(c.s, now)"> · <span :class="waitingFor(c.s, now)!.long ? 'font-extrabold underline' : ''" :title="`Waiting for you since ${formatClock(c.s.statusSince, true)}`">{{ waitingFor(c.s, now)!.text }}</span></template>
        </span>
        <span class="flex items-center gap-1.5 min-w-0 max-w-full mt-1">
          <span class="truncate text-[15px] font-semibold text-highlighted">{{ c.s.title || c.s.currentTask || 'No task yet' }}</span>
        </span>
        <span class="text-[13px] truncate max-w-full" :class="c.s.status === 'failed' ? 'text-red-700 dark:text-red-400' : 'text-toned'">{{ sessionPhase(c.s, now) }}</span>
      </button>
      <div v-if="c.s.status === 'needs_approval' && c.s.openApproval?.until" class="px-4 pb-3 flex justify-center">
        <ApprovalButtons :approval="c.s.openApproval" :session-id="c.s.id" />
      </div>

      <div v-if="c.total" class="border-t obs-border px-4 pt-3 pb-3 flex flex-col gap-3">
        <div class="flex justify-between text-xs text-muted">
          <span class="font-medium text-toned">Crew</span>
          <span class="tnum">{{ plural(c.total, 'subagent') }}<template v-if="c.working"> · {{ c.working }} working</template></span>
        </div>
        <div class="flex flex-wrap justify-center gap-3">
          <button
            v-for="a in c.agents" :key="a.id" type="button"
            class="w-[68px] flex flex-col items-center gap-1 cursor-pointer group"
            :aria-label="`${titleCase(a.type)}: ${agentMeta(a).label}. Open details.`"
            @click="open(c.s.id, 'overview', a.id)"
          >
            <span class="size-16 rounded-full border-[3px] overflow-hidden transition-colors duration-500 group-hover:brightness-95" :class="agentCircle(a)">
              <CrewBot kind="bolt" :state="boltState(a)" :color="headColor(a.type)" />
            </span>
            <span class="max-w-full truncate text-[11px] font-medium text-toned">{{ titleCase(a.type) }}</span>
          </button>
        </div>

        <ul class="rounded-md border obs-border divide-y divide-[var(--ui-border-muted)]">
          <li v-for="a in c.agents" :key="a.id">
            <button type="button" class="w-full flex items-start gap-2.5 px-2.5 py-2 text-left cursor-pointer hover:bg-elevated/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--obs-accent)]" @click="open(c.s.id, 'overview', a.id)">
              <span class="mt-1 size-2.5 shrink-0 rounded-[2px] border border-stone-800" :style="{ background: headColor(a.type) }" aria-hidden="true" />
              <!-- Two fixed lines (task, then action + model): a tool starting or ending must not change the row's height. -->
              <span class="flex-1 min-w-0 flex flex-col gap-0.5">
                <span class="flex items-baseline gap-2 text-[13px] min-w-0">
                  <span class="shrink-0 font-medium" :class="isLive(a) ? 'text-highlighted' : 'text-muted'">{{ titleCase(a.type) }}</span>
                  <span class="truncate text-muted">{{ a.description || 'No task description' }}</span>
                </span>
                <span class="flex items-baseline gap-2 text-[11px] text-dimmed min-w-0">
                  <span class="flex-1 min-w-0 truncate" :class="a.currentTool && isLive(a) ? 'font-mono' : ''" :title="a.currentTool ?? undefined">{{ agentAction(a) }}</span>
                </span>
              </span>
              <!-- Status, with model + effort right under it (space kept until the model is read, so the row never jumps). -->
              <span class="shrink-0 flex flex-col items-end gap-1 text-[11px]">
                <span class="rounded-md px-1.5 py-0.5 font-medium" :class="agentMeta(a).pill">{{ agentMeta(a).label }}</span>
                <span class="rounded-md border obs-border bg-elevated px-1.5 leading-4 text-toned whitespace-nowrap" :class="a.model || a.effort ? '' : 'invisible'">{{ modelEffortLabel(a.model, a.effort) ?? '–' }}</span>
              </span>
            </button>
          </li>
        </ul>
        <button v-if="c.hidden" type="button" class="self-start text-xs text-muted hover:text-highlighted underline cursor-pointer" @click="open(c.s.id)">{{ c.hidden }} more finished subagents</button>
      </div>
      <p v-else class="mx-4 mb-3 rounded-md border border-dashed obs-border px-3 py-2.5 text-center text-xs text-dimmed">No subagents.</p>

      <!-- min-h-9: the footer keeps its height with or without the Hide button. -->
      <div class="mt-auto border-t obs-border pl-4 pr-2 py-1.5 min-h-9 flex items-center gap-2 text-xs text-muted">
        <span class="flex-1 min-w-0 truncate tnum">{{ [formatDuration((c.s.endedAt ?? now) - c.s.startedAt), `${formatTokens(totalTokens(c.s.tokens))} tokens`].filter(Boolean).join(' · ') }}</span>
        <PinButton :id="c.s.id" />
        <UButton v-if="canHide(c.s)" size="xs" color="neutral" variant="ghost" icon="i-lucide-eye-off" :loading="hiding === c.s.id" title="Move to Idle and off the board. A new event in the session brings it back." @click="hide(c.s.id)">Hide</UButton>
      </div>
    </article>
  </div>
</template>
