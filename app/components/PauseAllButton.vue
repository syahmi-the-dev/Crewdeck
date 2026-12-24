<script setup lang="ts">
import { WORKING_STATUSES } from '#shared/types'

// Navbar: Pause every working session at once. Not a sudden stop: each agent (main and subagents) is handed an
// instruction with its next tool call to finish the step in hand, report and end the turn. Needs the hook
// installed with --stop. A paused session continues when it gets a new prompt or dashboard reply.
const live = useLive()
const busy = ref(false)
const working = computed(() => Object.values(live.value.sessions).filter(s => (WORKING_STATUSES as string[]).includes(s.status)))
const pausable = computed(() => working.value.filter(s => s.pause === 'available'))
const requested = computed(() => working.value.filter(s => s.pause === 'requested'))
const told = computed(() => working.value.filter(s => s.pause === 'told'))
const undo = computed(() => !pausable.value.length && requested.value.length > 0)
const targets = computed(() => (undo.value ? requested.value : pausable.value))
const title = computed(() => undo.value
  ? tr('Undo Pause for the sessions whose main agent has not been told yet')
  : pausable.value.length
    ? tr('Every working session is told to pause: each agent finishes the step it is on, reports and ends its turn. Send a prompt or reply to continue one.')
    : told.value.length
      ? trn(told.value.length, '{n} session was told to pause and is wrapping up', '{n} sessions were told to pause and are wrapping up')
      : working.value.length
        ? tr("Working sessions can't be paused from here: their hook does not wait for answers (node hooks/install.mjs --stop)")
        : tr('No session is working'))

async function run() {
  busy.value = true
  const method = undo.value ? 'DELETE' : 'POST'
  // allSettled: a session that finished in the meantime answers 409; the others are still paused.
  try { await Promise.allSettled(targets.value.map(s => $fetch(`/api/sessions/${s.id}/pause`, { method }))) } finally { busy.value = false }
}
</script>

<template>
  <UButton
    size="sm" color="neutral" variant="outline"
    :icon="undo ? 'i-lucide-undo-2' : 'i-lucide-pause'" :loading="busy" :disabled="!targets.length" :title="title"
    @click="run"
  >
    <span class="hidden lg:inline tnum">
      <template v-if="undo">{{ tr('Undo pause') }} ({{ targets.length }})</template>
      <template v-else-if="targets.length">{{ tr('Pause all') }} ({{ targets.length }})</template>
      <template v-else-if="told.length">{{ tr('Pausing') }} ({{ told.length }})</template>
      <template v-else>{{ tr('Pause all') }}</template>
    </span>
  </UButton>
</template>
