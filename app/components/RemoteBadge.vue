<script setup lang="ts">
import type { SessionView } from '#shared/types'

// On a board card: Remote Control is on for this New Chat, or was and lost its connection (turned on or off in its panel, DeskRemote.vue). Other
// sessions show nothing: Crewdeck can't tell for a chat it didn't start.
const props = defineProps<{ session: SessionView }>()
const lost = computed(() => !!props.session.desk?.remoteLost)
const label = computed(() => lost.value ? tr('Remote Control is disconnected') : tr('Remote Control is on'))
</script>

<template>
  <span
    v-if="session.desk?.remote || lost" role="img" :aria-label="label"
    class="shrink-0 inline-flex items-center gap-0.5 rounded-md px-1 py-0.5 ring-1 ring-inset"
    :class="lost ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 ring-amber-500/50' : 'bg-[var(--obs-accent-soft)] text-highlighted ring-[var(--obs-accent)]/50'"
    :title="lost ? tr('Remote Control is disconnected: the Claude app can’t reach this chat. Open the chat to connect it again.') : tr('Remote Control is on: this chat is also in the Claude app and on claude.ai')"
  ><UIcon name="i-lucide-smartphone" class="size-3.5" /><UIcon v-if="lost" name="i-lucide-unplug" class="size-3" /></span>
</template>
