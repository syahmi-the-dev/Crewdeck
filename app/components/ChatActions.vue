<script setup lang="ts">
// Under a final reply of Claude, shown while the mouse or the keyboard focus is on it, like in Claude Desktop: copy,
// fork, pin as chapter, read aloud, ask beside the chat. The row keeps its height, so nothing moves when it shows.
const props = defineProps<{ entryKey: string, text: string, ts: number, pinned: boolean, canAsk: boolean, forking: boolean }>()
const emit = defineEmits<{ fork: [], pin: [], ask: [] }>()
const bubbles = useChatBubbles()
const toast = useToast()
const { speaking, toggle } = useReadAloud()
const reading = computed(() => speaking.value === props.entryKey)
async function read() {
  if (!await toggle(props.entryKey, props.text)) toast.add({ title: tr('No voice on this computer'), description: isMac ? tr('Add one in System Settings → Accessibility → Spoken Content.') : tr('Add one in Windows Settings → Time & language → Speech.'), color: 'warning', icon: 'i-lucide-volume-x' })
}
</script>

<template>
  <div
    class="h-6 flex items-center gap-0.5 transition-opacity opacity-0 group-hover/reply:opacity-100 group-focus-within/reply:opacity-100 pointer-coarse:opacity-100"
    :class="[reading || forking ? '!opacity-100' : '', bubbles ? '-ml-1.5' : 'pl-3']"
  >
    <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-copy" :aria-label="tr('Copy this reply')" :title="tr('Copy')" @click="copyText(text, tr('Reply copied'))" />
    <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-git-fork" :loading="forking" :aria-label="tr('Fork from here')" :title="tr('Fork: a New Chat that knows everything up to this reply. This session stays as it is.')" @click="emit('fork')" />
    <UButton size="xs" :color="pinned ? 'primary' : 'neutral'" variant="ghost" :icon="pinned ? 'i-lucide-pin-off' : 'i-lucide-pin'" :aria-pressed="pinned" :aria-label="pinned ? tr('Unpin this chapter') : tr('Pin as chapter')" :title="pinned ? tr('Unpin this chapter') : tr('Pin as chapter: listed in the menu at the top right of the conversation')" @click="emit('pin')" />
    <UButton size="xs" :color="reading ? 'primary' : 'neutral'" variant="ghost" :icon="reading ? 'i-lucide-square' : 'i-lucide-volume-2'" :aria-label="reading ? tr('Stop reading') : tr('Read aloud')" :title="reading ? tr('Stop reading') : tr('Read aloud (a voice on this computer)')" @click="read" />
    <UButton v-if="canAsk" size="xs" color="neutral" variant="ghost" icon="i-lucide-message-circle-question" :aria-label="tr('Ask beside the chat')" :title="tr('Ask about this beside the chat (/btw): not part of the conversation, and the work goes on')" @click="emit('ask')" />
    <span class="ml-1 text-[11px] text-dimmed">{{ formatClock(ts) }}</span>
  </div>
</template>
