<script setup lang="ts">
import type { SessionView } from '#shared/types'
import { totalTokens, WORKING_STATUSES } from '#shared/types'

// One session in the live list: three short lines, and Approve / Deny when a request can be answered here.
// `highlighted`: the keyboard triage highlight (useTriage), a dashed neutral outline (status owns colour).
const props = defineProps<{ session: SessionView, selected?: boolean, highlighted?: boolean, showProject?: boolean }>()
defineEmits<{ select: [] }>()
const now = useNow()

const s = computed(() => props.session)
const meta = computed(() => sessionMeta(s.value))
const subagents = computed(() => s.value.agents.filter(a => !a.isMain))
const subagentsWorking = computed(() => subagents.value.filter(a => a.status === 'working' || a.status === 'needs_approval').length)
const phase = computed(() => sessionPhase(s.value, now.value))
const modelEffort = computed(() => sessionModelEffort(s.value))
const facts = computed(() => [
  subagentsWorking.value
    ? trn(subagents.value.length, '{working} of {n} subagent working', '{working} of {n} subagents working', { working: subagentsWorking.value })
    : subagents.value.length ? trn(subagents.value.length, '{n} subagent', '{n} subagents') : null,
  s.value.taskProgress ? tr('{done} of {total} tasks', { done: s.value.taskProgress.done, total: s.value.taskProgress.total }) : null,
  formatDuration((s.value.endedAt ?? now.value) - s.value.startedAt),
  formatTokens(totalTokens(s.value.tokens))
].filter(Boolean).join(' · '))

// Failed / Unresponsive otherwise stay on the board until the 12 h stale timer; one click moves it to Idle.
const dismissing = ref(false)
async function dismiss() {
  dismissing.value = true
  try { await $fetch(`/api/sessions/${s.value.id}/dismiss`, { method: 'POST' }) } finally { dismissing.value = false }
}
</script>

<template>
  <div
    :data-session-id="s.id"
    class="relative group border-b border-[var(--ui-border-muted)] obs-transition scroll-mt-[30px]"
    :class="[selected ? 'bg-[var(--obs-selected)]' : 'hover:bg-elevated/50', highlighted ? 'outline-2 outline-dashed -outline-offset-2 outline-[var(--ui-text-highlighted)]' : '']"
  >
    <PinButton :id="s.id" corner />
    <button
      type="button"
      class="w-full text-left px-3 py-2.5 flex flex-col gap-1 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--obs-accent)]"
      :aria-current="selected ? 'true' : undefined"
      :aria-label="`${tr('{name}, {status}.', { name: titleCase(s.projectName), status: meta.label })}${highlighted ? ` ${tr('Keyboard highlight.')}` : ''} ${s.title || s.currentTask || tr('No task yet')}`"
      @click="$emit('select')"
    >
      <span class="flex items-center gap-2 min-w-0">
        <span class="obs-dot" :class="[meta.dot, meta.pulse ? 'obs-pulse' : '']" aria-hidden="true" />
        <span class="flex-1 min-w-0 truncate text-[13px] font-semibold text-highlighted">{{ s.title || s.currentTask || tr('No task yet') }}</span>
        <span class="shrink-0 text-[11px] text-dimmed tnum" :title="tr('Last event {time}', { time: formatClock(s.lastEventAt, true) })">{{ formatAgo(s.lastEventAt, now) }}</span>
      </span>
      <span class="flex items-center gap-1.5 pl-4 text-xs text-muted min-w-0">
        <span v-if="showProject !== false" class="truncate rounded-md border px-1.5 leading-4 text-[11px] font-medium" v-bind="projectBadge(s.projectColor)">{{ titleCase(s.projectName) }}</span>
        <span class="shrink-0 font-mono text-[11px] text-dimmed">#{{ shortId(s.id) }}</span>
        <span
          v-if="s.permissionMode === 'bypassPermissions'"
          class="shrink-0 px-1 rounded-sm bg-red-600 text-white text-[10px] font-semibold uppercase tracking-wide"
          :title="tr('Permission mode: {mode}', { mode: 'bypassPermissions' })"
        >{{ tr('bypass') }}</span>
        <RemoteBadge :session="s" />
        <span class="ml-auto shrink-0" :class="meta.text">{{ meta.label }}<template v-if="waitingFor(s, now)"> · <span :class="waitingFor(s, now)!.long ? 'font-bold underline' : ''" :title="tr('Waiting for you since {time}', { time: formatClock(s.statusSince, true) })">{{ waitingFor(s, now)!.text }}</span></template></span>
      </span>
      <span class="pl-4 text-xs truncate" :class="s.status === 'failed' ? meta.text : 'text-muted'">{{ phase }}</span>
      <span class="pl-4 flex items-center gap-1.5 text-[11px] text-dimmed tnum min-w-0">
        <span v-if="modelEffort" class="shrink-0 rounded-md border obs-border bg-elevated px-1.5 leading-4 text-toned whitespace-nowrap">{{ modelEffort }}</span>
        <span class="truncate">{{ facts }}</span>
      </span>
    </button>
    <div v-if="s.status === 'needs_approval' && s.openApproval?.until" class="pl-7 pr-3 pb-2.5">
      <ApprovalButtons :approval="s.openApproval" :session-id="s.id" />
    </div>
    <div v-else-if="s.stop && (WORKING_STATUSES as string[]).includes(s.status)" class="pl-7 pr-3 pb-2.5">
      <StopButton :session="s" />
    </div>
    <div v-else-if="s.status === 'failed' || s.status === 'unresponsive'" class="pl-7 pr-3 pb-2.5">
      <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-bell-off" :loading="dismissing" :title="tr('Move to Idle. Typing in the session later brings it back.')" @click="dismiss">{{ tr('Dismiss') }}</UButton>
    </div>
  </div>
</template>
