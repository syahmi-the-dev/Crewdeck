<script setup lang="ts">
import type { SessionView } from '#shared/types'
import { WORKING_STATUSES } from '#shared/types'

// Stop from the dashboard (hooks/install.mjs --stop): Claude stops at its next tool call. Shown only while the
// session works and its hook can stop it; until it takes effect the click can be undone.
const props = defineProps<{ session: SessionView }>()
const busy = ref(false)
const error = ref<string | null>(null)
const working = computed(() => (WORKING_STATUSES as string[]).includes(props.session.status))

async function call(method: 'POST' | 'DELETE') {
  busy.value = true
  error.value = null
  try {
    await $fetch(`/api/sessions/${props.session.id}/stop`, { method })
  } catch (e: any) {
    error.value = e?.statusMessage || tr('Could not stop')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <span v-if="(working || (session.desk?.alive && session.status === 'needs_approval')) && session.stop" class="inline-flex items-center gap-2 shrink-0 text-[11px]">
    <template v-if="session.stop === 'requested'">
      <span class="text-muted">{{ tr('Stopping at the next tool call') }}</span>
      <button type="button" class="underline text-muted hover:text-highlighted" :disabled="busy" @click.stop="call('DELETE')">{{ tr('Undo') }}</button>
    </template>
    <UButton v-else size="xs" color="error" variant="outline" icon="i-lucide-square" :loading="busy" :title="session.desk?.alive ? tr('Stop what Claude is doing now (like Esc in Claude Code); the chat stays open') : tr('The agent stops at its next tool call; text it is writing now still finishes')" @click.stop="call('POST')">{{ tr('Stop') }}</UButton>
    <span v-if="error" class="text-red-600 dark:text-red-400">{{ error }}</span>
  </span>
</template>
