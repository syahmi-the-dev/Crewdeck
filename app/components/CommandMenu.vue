<script setup lang="ts">
import type { CommandInfo } from '#shared/types'

// The "/" list above a message box (useCommandPicker): built-in commands and skills, like Claude Code's own menu.
const props = defineProps<{ id: string, matches: CommandInfo[], index: number, loading: boolean }>()
const emit = defineEmits<{ pick: [name: string], hover: [index: number] }>()
const listEl = useTemplateRef<HTMLElement>('listEl')
watch(() => props.index, i => nextTick(() => listEl.value?.querySelector(`#${props.id}-${i}`)?.scrollIntoView({ block: 'nearest' })))
const heading = (i: number) => {
  const k = props.matches[i]?.kind
  if (i > 0 && props.matches[i - 1]?.kind === k) return null
  return k === 'skill' ? tr('Skills') : k === 'command' ? tr('Commands') : null
}
</script>

<template>
  <ul :id="id" ref="listEl" role="listbox" :aria-label="tr('Commands and skills')" class="max-h-80 overflow-y-auto overflow-x-hidden rounded-xl border obs-border bg-default py-1 shadow-lg">
    <li v-if="loading && !matches.length" class="px-3 py-2 text-xs text-muted">{{ tr('Loading commands…') }}</li>
    <li v-else-if="!matches.length" class="px-3 py-2 text-xs text-muted">{{ tr('No matching command or skill') }}</li>
    <template v-for="(k, i) in matches" :key="k.name">
      <li v-if="heading(i)" role="presentation" class="px-3 pt-2 pb-1 obs-label">{{ heading(i) }}</li>
      <li
        :id="`${id}-${i}`" role="option" :aria-selected="i === index" class="cursor-pointer px-3 py-1.5 text-sm flex items-baseline gap-3 min-w-0"
        :class="i === index ? 'bg-elevated' : ''" @mousedown.prevent="emit('pick', k.name)" @mousemove="emit('hover', i)"
      >
        <span class="shrink-0 font-mono text-[13px] text-highlighted">/{{ k.name }}<span v-if="k.argumentHint" class="text-dimmed"> {{ k.argumentHint }}</span></span>
        <span v-if="k.description" class="min-w-0 truncate text-xs text-muted">{{ k.description }}</span>
      </li>
    </template>
  </ul>
</template>
