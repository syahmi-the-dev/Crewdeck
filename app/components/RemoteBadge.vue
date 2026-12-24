<script setup lang="ts">
import type { SessionView } from '#shared/types'

// On a board card: Remote Control is on for this New Chat (turned on or off in its panel, DeskRemote.vue). Other
// sessions show nothing: Crewdeck can't tell for a chat it didn't start.
defineProps<{ session: SessionView }>()
</script>

<template>
  <span
    v-if="session.desk?.remote" role="img" :aria-label="tr('Remote Control is on')"
    class="shrink-0 inline-flex items-center rounded-md px-1 py-0.5 bg-[var(--obs-accent-soft)] text-highlighted ring-1 ring-inset ring-[var(--obs-accent)]/50"
    :title="tr('Remote Control is on: this chat is also in the Claude app and on claude.ai')"
  ><UIcon name="i-lucide-smartphone" class="size-3.5" /></span>
</template>
