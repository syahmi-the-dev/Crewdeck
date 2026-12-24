<script setup lang="ts">
// Pin / unpin a session on the Live board (usePins). `corner`: drawn over a card's bottom-right corner (List row,
// whose whole face is one button), shown on hover or focus, always while pinned.
const props = defineProps<{ id: string, corner?: boolean }>()
const { isPinned, toggle } = usePins()
const pinned = computed(() => isPinned(props.id))
</script>

<template>
  <UButton
    size="xs" :color="pinned ? 'primary' : 'neutral'" :variant="pinned ? 'soft' : 'ghost'" :icon="pinned ? 'i-lucide-pin-off' : 'i-lucide-pin'"
    :aria-label="pinned ? tr('Unpin') : tr('Pin to the top of the board')" :aria-pressed="pinned" :title="pinned ? tr('Unpin') : tr('Pin: keep it first on the board')"
    :class="corner ? ['absolute right-1.5 bottom-1.5 z-[1] bg-default', pinned ? '' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'] : ''"
    @click.stop="toggle(id)"
  />
</template>
