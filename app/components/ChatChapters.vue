<script setup lang="ts">
import type { Chapter } from '~/composables/useChapters'

// The conversation's chapters (replies you pinned) at its top right: a few dashes, which open into the list of titles
// while the mouse or the keyboard focus is on them. The brighter one is where you are. A click scrolls there.
defineProps<{ chapters: Chapter[], current: string | null, loaded: (key: string) => boolean }>()
defineEmits<{ go: [key: string | null], unpin: [chapter: Chapter] }>()
</script>

<template>
  <nav v-if="chapters.length" class="group/ch absolute top-1 right-2.5 z-10 max-w-[min(20rem,80%)]" :aria-label="tr('Chapters')">
    <div class="rounded-md border border-transparent p-1 group-hover/ch:border-[var(--ui-border)] group-focus-within/ch:border-[var(--ui-border)] bg-[var(--obs-surface)]/80 group-hover/ch:bg-[var(--obs-surface)] group-focus-within/ch:bg-[var(--obs-surface)] group-hover/ch:shadow-lg group-focus-within/ch:shadow-lg">
      <div v-for="c in [null, ...chapters]" :key="c?.key ?? 'start'" class="group/row flex items-center">
        <button
          type="button" class="min-w-0 flex-1 flex items-center justify-end gap-2 rounded px-1 h-2 group-hover/ch:h-7 group-focus-within/ch:h-7 text-left text-[13px] cursor-pointer hover:bg-elevated disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[var(--obs-accent)]"
          :class="current === (c?.key ?? null) ? 'text-highlighted font-medium' : 'text-muted'" :aria-current="current === (c?.key ?? null) ? 'true' : undefined"
          :aria-label="c?.title ?? tr('Session start')" :disabled="!!c && !loaded(c.key)" :title="c && !loaded(c.key) ? tr('Too far back: this part of the conversation is not loaded') : c?.title" @click="$emit('go', c?.key ?? null)"
        >
          <span class="hidden group-hover/ch:block group-focus-within/ch:block min-w-0 flex-1 truncate">{{ c?.title ?? tr('Session start') }}</span>
          <span class="h-0.5 w-3.5 shrink-0 rounded-full" :class="current === (c?.key ?? null) ? 'bg-[var(--ui-text-highlighted)]' : 'bg-[var(--ui-text-dimmed)]/60'" aria-hidden="true" />
        </button>
        <UButton v-if="c" size="xs" color="neutral" variant="ghost" icon="i-lucide-x" class="hidden group-hover/ch:inline-flex group-focus-within/ch:inline-flex shrink-0" :aria-label="tr('Unpin {title}', { title: c.title })" :title="tr('Unpin')" @click="$emit('unpin', c)" />
        <span v-else class="hidden group-hover/ch:block group-focus-within/ch:block w-6 shrink-0" />
      </div>
    </div>
  </nav>
</template>
